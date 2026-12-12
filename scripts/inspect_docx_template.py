from __future__ import annotations

import sys
from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph


def main() -> None:
    document = Document(sys.argv[1])
    print(f"paragraphs={len(document.paragraphs)} tables={len(document.tables)} sections={len(document.sections)}")
    for index, paragraph in enumerate(document.paragraphs):
        text = paragraph.text.strip()
        if text:
            print(f"P{index}: {text[:500]}")
    for table_index, table in enumerate(document.tables):
        print(f"\nTABLE {table_index}: rows={len(table.rows)} cols={len(table.columns)}")
        for row_index, row in enumerate(table.rows):
            cells = []
            for cell_index, cell in enumerate(row.cells):
                text = " / ".join(part.strip() for part in cell.text.splitlines() if part.strip())
                cells.append(f"C{cell_index}={text[:260]}")
            print(f"R{row_index}: " + " | ".join(cells))


if __name__ == "__main__":
    main()
