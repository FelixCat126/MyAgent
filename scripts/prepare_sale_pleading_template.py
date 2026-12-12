from __future__ import annotations

import hashlib
import json
import sys
from copy import deepcopy
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION_START
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn


def replace_paragraph(paragraph, text: str) -> None:
    run_properties = None
    for run in paragraph.runs:
        if run._r.rPr is not None:
            run_properties = deepcopy(run._r.rPr)
            break
    for child in list(paragraph._p):
        if child.tag != qn("w:pPr"):
            paragraph._p.remove(child)
    run = paragraph.add_run()
    if run_properties is not None:
        run._r.insert(0, run_properties)
    lines = text.split("\n")
    run.text = lines[0]
    for line in lines[1:]:
        run.add_break()
        run.add_text(line)


def set_cell(cell, text: str) -> None:
    first = cell.paragraphs[0]
    for paragraph in list(cell.paragraphs[1:]):
        cell._tc.remove(paragraph._p)
    replace_paragraph(first, text)


def set_dynamic_page_number(footer) -> None:
    footer.is_linked_to_previous = False
    paragraph = footer.paragraphs[0] if footer.paragraphs else footer.add_paragraph()
    for extra in list(footer.paragraphs[1:]):
        extra._element.getparent().remove(extra._element)
    for child in list(paragraph._p):
        if child.tag != qn("w:pPr"):
            paragraph._p.remove(child)
    paragraph.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    field = OxmlElement("w:fldSimple")
    field.set(qn("w:instr"), "PAGE \\* arabic")
    run = OxmlElement("w:r")
    text = OxmlElement("w:t")
    text.text = "1"
    run.append(text)
    field.append(run)
    paragraph._p.append(field)


def main() -> None:
    source = Path(sys.argv[1])
    destination = Path(sys.argv[2])
    document = Document(source)
    signature_paragraph = document.paragraphs[18]
    signature = signature_paragraph._p
    body = document._element.body
    after_signature = False
    for child in list(body):
        if child is signature:
            after_signature = True
            continue
        if after_signature and child.tag != qn("w:sectPr"):
            body.remove(child)

    for paragraph in list(document.paragraphs):
        if paragraph._p is not signature and not paragraph.text.strip():
            paragraph._element.getparent().remove(paragraph._element)
    for section_index, section in enumerate(document.sections):
        if section_index:
            section.start_type = WD_SECTION_START.CONTINUOUS
        for footer in (section.footer, section.even_page_footer, section.first_page_footer):
            set_dynamic_page_number(footer)
    page_numbering = document.sections[0]._sectPr.find(qn("w:pgNumType"))
    if page_numbering is None:
        page_numbering = OxmlElement("w:pgNumType")
        document.sections[0]._sectPr.append(page_numbering)
    page_numbering.set(qn("w:start"), "1")
    for table in document.tables:
        for row in table.rows:
            properties = row._tr.get_or_add_trPr()
            if properties.find(qn("w:cantSplit")) is None:
                properties.append(OxmlElement("w:cantSplit"))
    for table_index, row_index in ((0, 1), (2, 2), (3, 3), (5, 2)):
        for cell in document.tables[table_index].rows[row_index].cells:
            for paragraph in cell.paragraphs:
                properties = paragraph._p.get_or_add_pPr()
                if properties.find(qn("w:keepNext")) is None:
                    properties.append(OxmlElement("w:keepNext"))
    for height in document.tables[5].rows[4]._tr.get_or_add_trPr().findall(qn("w:trHeight")):
        document.tables[5].rows[4]._tr.get_or_add_trPr().remove(height)
    signature_properties = signature_paragraph._p.get_or_add_pPr()
    if signature_properties.find(qn("w:keepLines")) is None:
        signature_properties.append(OxmlElement("w:keepLines"))

    mappings = {
        (0, 3, 1): "名称：[[claimantName]]\n住所地（主要办事机构所在地）：[[claimantAddress]]",
        (0, 4, 1): "注册地/登记地：[[claimantRegisteredAddress]]\n法定代表人/负责人：[[claimantRepresentative]]\n统一社会信用代码：[[claimantCreditCode]]\n类型：[[claimantOrgType]]",
        (0, 4, 2): "职务：[[claimantRepresentativeTitle]]\n联系电话：[[claimantContact]]",
        (1, 2, 1): "名称：[[respondentName]]\n住所地（主要办事机构所在地）：[[respondentAddress]]",
        (1, 3, 1): "注册地/登记地：[[respondentRegisteredAddress]]\n法定代表人/负责人：[[respondentRepresentative]]\n统一社会信用代码：[[respondentCreditCode]]\n类型：[[respondentOrgType]]",
        (1, 3, 2): "职务：[[respondentRepresentativeTitle]]\n联系电话：[[respondentContact]]",
        (2, 3, 0): "[[claims]]",
        (2, 4, 1): "[[priceClaim]]",
        (2, 5, 1): "[[interestClaim]]",
        (2, 6, 1): "[[lossClaim]]",
        (2, 7, 1): "[[defectRemedy]]",
        (2, 8, 1): "[[performanceRemedy]]",
        (2, 9, 1): "[[guaranteeClaim]]",
        (2, 10, 1): "[[realizationCosts]]",
        (2, 11, 1): "[[litigationCosts]]",
        (2, 12, 1): "[[otherClaims]]",
        (2, 13, 1): "[[claimAmount]]",
        (3, 1, 1): "[[jurisdictionClause]]",
        (3, 2, 1): "[[preservation]]",
        (3, 4, 0): "[[facts]]",
        (3, 5, 1): "[[contractSigning]]",
        (3, 6, 1): "[[contractParties]]",
        (3, 7, 1): "[[subjectMatter]]",
        (3, 8, 1): "[[priceAndPayment]]",
        (3, 9, 1): "[[deliveryTerms]]",
        (3, 10, 1): "[[qualityTerms]]",
        (3, 11, 1): "[[breachTerms]]",
        (4, 0, 1): "[[performancePaid]]",
        (4, 0, 2): "[[performanceOverdue]]",
        (4, 0, 3): "[[performanceUnpaid]]",
        (4, 0, 4): "[[performanceDelivered]]",
        (4, 1, 1): "[[delayFacts]]",
        (4, 2, 1): "[[demandFacts]]",
        (4, 3, 1): "[[qualityDispute]]",
        (4, 4, 1): "[[nonconformance]]",
        (4, 5, 1): "[[qualityNegotiation]]",
        (4, 6, 1): "[[terminationNotice]]",
        (4, 7, 1): "[[damagesCalculation]]",
        (4, 8, 1): "[[guaranteeFacts]]",
        (4, 9, 1): "[[guaranteeFacts]]",
        (4, 10, 1): "[[guaranteeFacts]]",
        (4, 11, 1): "[[guaranteeFacts]]",
        (4, 12, 1): "[[guaranteeFacts]]",
        (4, 13, 1): "[[guaranteeFacts]]",
        (4, 14, 1): "[[guaranteeFacts]]",
        (4, 15, 1): "[[liabilityBasis]]",
        (5, 0, 1): "[[otherNotes]]",
        (5, 1, 1): "[[evidenceList]]",
        (5, 3, 1): "[[mediationKnowledge]]",
        (5, 4, 1): "[[mediationBenefits]]",
        (5, 5, 1): "[[mediationPreference]]",
    }
    for (table_index, row_index, cell_index), value in mappings.items():
        set_cell(document.tables[table_index].rows[row_index].cells[cell_index], value)
    replace_paragraph(signature_paragraph, "具状人（签字、盖章）：[[signatureName]]\n日期：[[signatureDate]]")

    destination.parent.mkdir(parents=True, exist_ok=True)
    document.save(destination)
    manifest = {
        "id": "sale-contract-elements-2025",
        "name": "民事起诉状（买卖合同纠纷）",
        "version": "2025-07-14",
        "kind": "official",
        "sourcePage": "https://www.gdqyfy.gov.cn/qyzynet/ssws/16811.jhtml",
        "sourceFile": "https://www.gdqyfy.gov.cn/qyzynet/u/cms/www/202507/23094407aaov.docx",
        "authority": "广东省清远市中级人民法院；最高人民法院、司法部、中华全国律师协会推广示范文本",
        "sourceSha256": hashlib.sha256(source.read_bytes()).hexdigest(),
        "templateSha256": hashlib.sha256(destination.read_bytes()).hexdigest(),
        "notes": "仅保留空白民事起诉状及前六个表格；答辩状和填写实例已移除。字段在表格内填充，不改变要素结构。",
    }
    destination.with_suffix(".json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"tables": len(document.tables), "paragraphs": len(document.paragraphs), "template": str(destination), "sha256": manifest["templateSha256"]}, ensure_ascii=False))


if __name__ == "__main__":
    main()
