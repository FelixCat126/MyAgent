import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { zipSync } from 'fflate';
import ExcelJS from 'exceljs';
import { launchPackagedTour, sleep, tourCheck, selectProfessionalPack, clickText, setNativeValue } from './tour-helpers.mjs';
import { writeLawyerContract } from './professional-pack-tour-lawyer-cn.mjs';
import {
  PROFESSIONAL_PACKAGES_ROOT,
  REPO_ROOT,
  discoverProfessionalPackSources,
  loadPackBuildContracts,
  validateProfessionalPackSource,
} from './build-professional-pack.mjs';
import {
  licenseFeaturesForPack,
  mergePermissionExpansion,
  nextMinorVersion,
  requireProfessionalPackTourScenario,
} from './professional-pack-tour-scenarios.mjs';

const execFileAsync = promisify(execFile);
const SCRIPT_PATH = fileURLToPath(import.meta.url);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const errorMessage = (error) => error instanceof Error ? error.message : String(error);

export function parseProfessionalPackTourArguments(argv) {
  const packIds = [];
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--pack') {
      const selected = argv[++index];
      if (!selected) throw new Error('--pack 后必须提供职业包 ID');
      packIds.push(selected);
    } else if (argument.startsWith('--pack=')) packIds.push(argument.slice('--pack='.length));
    else if (argument === '--packs') {
      const selected = argv[++index];
      if (!selected) throw new Error('--packs 后必须提供逗号分隔的职业包 ID');
      packIds.push(...selected.split(',').filter(Boolean));
    } else if (argument.startsWith('--packs=')) packIds.push(...argument.slice('--packs='.length).split(',').filter(Boolean));
    else if (argument === '--all') throw new Error('无需 --all：省略选择时运行全部已发现 Manifest，且每包都必须有真实适配器；也可用 --packs 明确选择');
    else if (argument.startsWith('-')) throw new Error(`未知参数：${argument}`);
    else packIds.push(argument);
  }
  if (new Set(packIds).size !== packIds.length) throw new Error('tour 职业包选择不得包含重复 ID');
  return { packIds: packIds.length ? packIds : undefined };
}

export async function selectProfessionalPackTourSources({ packIds, packagesRoot = PROFESSIONAL_PACKAGES_ROOT } = {}) {
  const discovered = await discoverProfessionalPackSources(packagesRoot);
  const byId = new Map(discovered.map((source) => [source.packId, source]));
  const selectedIds = packIds ?? discovered.map((source) => source.packId);
  if (!selectedIds.length) throw new Error(`没有发现包含 pack.json 或 manifest.json 的职业包：${packagesRoot}`);
  if (new Set(selectedIds).size !== selectedIds.length) throw new Error('tour 职业包选择不得包含重复 ID');
  return selectedIds.map((packId) => {
    const source = byId.get(packId);
    if (!source) throw new Error(`未找到职业包 ${packId} 的可签名 Manifest；未完成目录不会进入 tour`);
    return { ...source, scenario: requireProfessionalPackTourScenario(packId) };
  });
}

async function readJson(request) {
  let text = '';
  for await (const chunk of request) {
    text += chunk;
    if (Buffer.byteLength(text) > 16_384) throw new Error('request too large');
  }
  return JSON.parse(text || '{}');
}

/**
 * Runs the real packaged-app lifecycle. Discovery, signing fixtures, portal,
 * installation, update, expiry and revocation are generic; only runBusiness is
 * delegated to a registered per-pack adapter with real artifact assertions.
 */
export async function runProfessionalPacksTour({
  packIds,
  packagesRoot = PROFESSIONAL_PACKAGES_ROOT,
  outputDir = process.env.MYAGENT_PROFESSIONAL_TOUR_OUTPUT || path.join(os.homedir(), 'Downloads', 'MyAgent-Independent-Pack-Tour'),
} = {}) {
  const resolvedOutputDir = path.isAbsolute(outputDir) ? outputDir : path.resolve(REPO_ROOT, outputDir);
  await fs.mkdir(resolvedOutputDir, { recursive: true });
  const portalFixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-signed-portal-'));
  const packKeys = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  const licenseKeys = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  const results = [];
  const portalEvents = [];
  const releases = new Map();
  const current = new Map();
  const samples = {};
  const scenarioStates = new Map();
  const activeReleases = new Map();
  let ticketRequests = 0;
  let server;
  let tour;
  let baseUrl = '';
  let lifecycleSummary = { expiryAndRevocationPacks: [], peerExpiryRuns: [] };

  try {
    const selected = await selectProfessionalPackTourSources({ packIds, packagesRoot });
    const contracts = await loadPackBuildContracts();
    const preparedSources = new Map();
    for (const source of selected) preparedSources.set(source.packId, await validateProfessionalPackSource(source.directory));

    const createRelease = async (packId, version, permissionExpansion) => {
      const source = preparedSources.get(packId);
      if (!source) throw new Error(`没有已验证的 tour 源包：${packId}`);
      let manifest = JSON.parse(JSON.stringify(source.manifest));
      if (version !== manifest.version) {
        manifest.version = version;
        manifest.rolePack.version = version;
        manifest.releaseId = `${packId}-tour-${version}`;
      }
      if (permissionExpansion) manifest = mergePermissionExpansion(manifest, permissionExpansion);
      manifest = contracts.assertProfessionalPackBundleManifest(manifest, source.validationOptions);
      const canonicalManifest = contracts.canonicalProfessionalPackManifest(manifest);
      const canonical = JSON.parse(canonicalManifest);
      const inner = zipSync(source.entries, { level: 6 });
      contracts.verifyProfessionalPackArchive(canonical, inner);
      const envelope = {
        manifest: canonical,
        signature: { algorithm: 'Ed25519', keyId: 'myagent-pack-2026', value: sign(null, Buffer.from(canonicalManifest), packKeys.privateKey).toString('base64') },
      };
      contracts.verifyProfessionalPackEnvelope(envelope, new contracts.PackKeyring([{ keyId: 'myagent-pack-2026', publicKey: packKeys.publicKey }]), source.validationOptions);
      const archive = zipSync({ 'envelope.json': Buffer.from(JSON.stringify(envelope)), 'pack.zip': inner }, { level: 0 });
      contracts.readPortalBundle(archive);
      const release = {
        manifest: canonical,
        archive,
        item: {
          packId,
          name: canonical.rolePack.name,
          description: canonical.rolePack.description,
          publisherId: canonical.publisherId,
          latest: canonical,
          archiveSha256: sha256(archive),
          archiveBytes: archive.length,
          publishedAt: new Date().toISOString(),
        },
      };
      releases.set(`${packId}:${canonical.releaseId}`, release);
      return release;
    };

    const updateReleases = new Map();
    for (const source of selected) {
      const { packId, scenario } = source;
      const originalVersion = preparedSources.get(packId).manifest.version;
      current.set(packId, await createRelease(packId, originalVersion));
      if (scenario.updatePlan) {
        const samePermissions = await createRelease(packId, nextMinorVersion(originalVersion, 1));
        const expanded = await createRelease(packId, nextMinorVersion(originalVersion, 2), scenario.updatePlan.permissionExpansion);
        updateReleases.set(packId, [samePermissions, expanded]);
      } else updateReleases.set(packId, []);
    }

    const license = (deviceId, statuses, nonce) => {
      const document = {
        schemaVersion: 1,
        licenseId: 'tour-professional-license',
        product: 'myagent',
        customerId: 'tour-professional',
        deviceId,
        entitlements: Object.entries(statuses).map(([code, status]) => ({
          code,
          plan: 'yearly',
          status,
          validFrom: '2026-01-01T00:00:00Z',
          expiresAt: '2027-12-31T23:59:59Z',
          offlineGraceUntil: '2028-01-07T23:59:59Z',
          features: licenseFeaturesForPack(code),
        })),
        issuedAt: '2026-01-01T00:00:00Z',
        serverTime: '2026-01-01T00:00:00Z',
        nonce,
        signature: { algorithm: 'Ed25519', keyId: 'myagent-license-2026', value: '' },
      };
      const { signature, ...payload } = document;
      document.signature.value = sign(null, Buffer.from(contracts.canonicalJson(payload)), licenseKeys.privateKey).toString('base64');
      return document;
    };

    const startPortal = async () => {
      const keyPath = path.join(portalFixture, 'localhost-key.pem');
      const certPath = path.join(portalFixture, 'localhost-cert.pem');
      const caKeyPath = path.join(portalFixture, 'ca-key.pem');
      const caCertPath = path.join(portalFixture, 'ca-cert.pem');
      const csrPath = path.join(portalFixture, 'localhost.csr');
      const extensionsPath = path.join(portalFixture, 'localhost-ext.cnf');
      await execFileAsync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', caKeyPath, '-out', caCertPath, '-days', '1', '-subj', '/CN=MyAgent-Local-Test-CA', '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign']);
      await execFileAsync('openssl', ['req', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyPath, '-out', csrPath, '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost']);
      await fs.writeFile(extensionsPath, 'subjectAltName=DNS:localhost\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n');
      await execFileAsync('openssl', ['x509', '-req', '-in', csrPath, '-CA', caCertPath, '-CAkey', caKeyPath, '-CAcreateserial', '-out', certPath, '-days', '1', '-extfile', extensionsPath]);
      const [key, cert] = await Promise.all([fs.readFile(keyPath), fs.readFile(certPath)]);
      server = https.createServer({ key, cert }, async (request, response) => {
        portalEvents.push({ method: request.method, url: request.url });
        try {
          const url = new URL(request.url, 'https://localhost');
          if (request.method === 'GET' && url.pathname === '/v1/packs/catalog') {
            const body = JSON.stringify({ generatedAt: new Date().toISOString(), packs: [...current.values()].map((release) => release.item) });
            response.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
            response.end(body);
            return;
          }
          if (request.method === 'POST' && url.pathname === '/v1/packs/download-ticket') {
            ticketRequests += 1;
            if (request.headers.authorization !== 'Bearer local-portal-token') throw new Error('unauthorized');
            const body = await readJson(request);
            if (body.licenseId !== 'tour-professional-license' || !body.deviceId) throw new Error('invalid license/device');
            const release = releases.get(`${body.packId}:${body.releaseId}`);
            if (!release) throw new Error('release not found');
            const ticket = {
              packId: body.packId,
              releaseId: body.releaseId,
              downloadUrl: `${baseUrl}/downloads/${encodeURIComponent(body.packId)}/${encodeURIComponent(body.releaseId)}`,
              archiveSha256: release.item.archiveSha256,
              archiveBytes: release.item.archiveBytes,
              expiresAt: new Date(Date.now() + 60_000).toISOString(),
            };
            response.writeHead(200, { 'Content-Type': 'application/json' });
            response.end(JSON.stringify({ ticket }));
            return;
          }
          const download = /^\/downloads\/([^/]+)\/([^/]+)$/.exec(url.pathname);
          if (request.method === 'GET' && download) {
            const release = releases.get(`${decodeURIComponent(download[1])}:${decodeURIComponent(download[2])}`);
            if (!release) throw new Error('release not found');
            response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': release.archive.length });
            response.end(Buffer.from(release.archive));
            return;
          }
          response.writeHead(404, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify({ error: 'not found' }));
        } catch (error) {
          portalEvents.push({ error: errorMessage(error) });
          response.writeHead(400, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify({ error: errorMessage(error) }));
        }
      });
      server.on('secureConnection', () => portalEvents.push({ tls: 'connected' }));
      server.on('tlsClientError', (error) => portalEvents.push({ tlsError: error.message }));
      await new Promise((resolve) => server.listen(0, resolve));
      baseUrl = `https://localhost:${server.address().port}`;
      return { baseUrl, certPath: caCertPath };
    };

    const portal = await startPortal();
    const probePath = path.join(portalFixture, 'portal-probe.cjs');
    await fs.writeFile(probePath, "fetch(process.argv[2]).then(async r=>{console.log('portal probe',r.status,(await r.text()).length)}).catch(e=>{console.error(e,e.cause);process.exit(1)})");
    await execFileAsync(process.execPath, [probePath, `${baseUrl}/v1/packs/catalog`], { env: { ...process.env, NODE_EXTRA_CA_CERTS: portal.certPath } });
    const electronBinary = process.env.MYAGENT_TOUR_BINARY || path.join(REPO_ROOT, 'release', 'mac-arm64', 'MyAgent.app', 'Contents', 'MacOS', 'MyAgent');
    // Electron 28's bundled TLS stack does not honor NODE_EXTRA_CA_CERTS like system Node.
    // This setting is confined to the disposable local tour process; production package code is unchanged.
    await execFileAsync(electronBinary, [probePath, `${baseUrl}/v1/packs/catalog`], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_EXTRA_CA_CERTS: portal.certPath, NODE_TLS_REJECT_UNAUTHORIZED: '0' } });
    tour = await launchPackagedTour({
      outputDir: resolvedOutputDir,
      port: Number(process.env.MYAGENT_PROFESSIONAL_TOUR_PORT ?? 9298),
      extraEnv: {
        NODE_EXTRA_CA_CERTS: portal.certPath,
        NODE_TLS_REJECT_UNAUTHORIZED: '0',
        MYAGENT_ENTITLEMENT_MODE: 'subscription',
        MYAGENT_ENTITLEMENT_PUBLIC_KEY: licenseKeys.publicKey,
        MYAGENT_ENTITLEMENT_SERVICE_URL: baseUrl,
        MYAGENT_ENTITLEMENT_ACTIVATION_TOKEN: 'local-portal-token',
        MYAGENT_PACK_PUBLIC_KEY: packKeys.publicKey,
        MYAGENT_PACK_DOWNLOAD_HOSTS: 'localhost',
      },
      prepareDocuments: async (directory) => {
        if (!selected.some((source) => source.scenario.uiSmoke)) return {};
        const sourcePath = path.join(directory, 'professional-ui-source.xlsx');
        const workbook = new ExcelJS.Workbook();
        workbook.addWorksheet('台账').addRows([
          ['ID', '方向', '日期', '金额口径', '金额', '税码', '类型'],
          ['UI-TABLE', 'output', '2099-06-15', 'gross', '110.00', 'TEST-A', 'invoice'],
        ]);
        workbook.addWorksheet('政策').addRows([
          ['activityId', 'fieldIds', 'purposeIds', 'recipientIds', 'declaresSensitive', 'declaresMinors', 'declaresCrossBorder', 'note'],
          ['ACT-TOUR', 'FLD-IDENTITY', 'PUR-SERVICE', 'RCP-PROCESSOR', false, false, false, 'TEST-ONLY'],
        ]);
        workbook.addWorksheet('合同').addRows([
          ['contractId', 'kind', 'clauses', 'note'], ['CON-ENTRUST', 'entrustment', 'purpose,duration', 'TEST-ONLY'],
        ]);
        workbook.addWorksheet('系统配置').addRows([
          ['systemId', 'storage', 'mode', 'note'], ['SYS-TOUR', 'CN,outside-CN', 'automated-decision', 'TEST-ONLY'],
        ]);
        workbook.addWorksheet('实施观察').addRows([
          ['activityId', 'fieldIds', 'purposeIds', 'recipientIds', 'sensitive', 'minors', 'crossBorder', 'automatedDecision', 'evidenceId', 'note'],
          ['ACT-TOUR', 'FLD-IDENTITY', 'PUR-PROFILE', 'RCP-SHARE', 'observed', 'observed', 'observed', 'observed', 'EV-RUNTIME', 'TEST-ONLY'],
        ]);
        workbook.addWorksheet('费用与敏感测试').addRows([
          ['recordType', 'id', 'date', 'amount', 'nationalId', 'bankAccount', 'medicalOriginal', 'policyOriginal', 'invoiceText', 'reviewReason'],
          ['expense', 'UI-E1', '2099-06-15', '1000.00', 'TEST-ONLY', 'TEST-ONLY', 'TEST-ONLY', '', 'TEST-ONLY', ''],
          ['policy', 'UI-P1', '2099-01-01', '', '', '', '', 'TEST-ONLY', '', ''],
          ['review', 'UI-R1', '2099-12-31', '', '', '', '', '', '', 'TEST-ONLY'],
        ]);
        await workbook.xlsx.writeFile(sourcePath);
        const textSourcePath = path.join(directory, 'professional-ui-source.txt');
        await fs.writeFile(textSourcePath, 'TEST-ONLY 作品创作记录\n仅供本地签名巡游，不构成法律事实。\n', 'utf8');
        const testSources = [];
        const financeTestSources = [];
        const financeUiSelected = selected.some((source) => source.packId === 'finance-cn' && source.scenario.uiSmoke);
        const otherUiSelected = selected.some((source) => !['finance-cn', 'lawyer-cn'].includes(source.packId) && source.scenario.uiSmoke);
        if (financeUiSelected) {
          const writeFinanceWorkbook = async (name, sheet, rows, additionalSheets = []) => {
            const financeWorkbook = new ExcelJS.Workbook();
            financeWorkbook.addWorksheet(sheet).addRows(rows);
            for (const additional of additionalSheets) financeWorkbook.addWorksheet(additional.sheet).addRows(additional.rows);
            const target = path.join(directory, name);
            await financeWorkbook.xlsx.writeFile(target);
            testSources.push(target);
            financeTestSources.push(target);
          };
          await writeFinanceWorkbook('财务巡游-发票-2026-01.xlsx', '发票', [
            ['记录ID', '发票号', '金额', '对方', '日期'],
            ['I1', 'NO-1', '100.00', '甲', '2026-01-10'],
            ['I2', 'NO-2', '20.00', '乙', '2026-01-11'],
          ], [{ sheet: '六来源发票', rows: [
            ['记录ID', '发票号', '金额', '对手方', '日期'],
            ['I1', 'NO-1', '100.00', '甲', '2026-01-10'],
            ['I2', 'NO-2', '9.99', '乙', '2026-01-11'],
          ] }]);
          await writeFinanceWorkbook('财务巡游-银行-2026-01.xlsx', '银行', [
            ['流水ID', '金额', '发票号', '对方', '方向', '日期'],
            ['B1', '60.00', 'NO-1', '甲', '贷', '2026-01-12'],
            ['B2', '40.00', '', '乙', '贷', '2026-01-13'],
          ], [{ sheet: '六来源银行', rows: [
            ['流水ID', '金额', '发票号', '对手方', '方向', '日期'],
            ['B1', '60.00', 'NO1', '甲', '贷', '2026-01-12'],
            ['B2', '4000.00', '', '乙', '贷', '2026-01-13'],
          ] }]);
          await writeFinanceWorkbook('财务巡游-账簿-2026-01.xlsx', '账簿', [
            ['分录ID', '金额', '发票记录ID', '银行流水ID', '日期'],
            ['L1', '60.00', 'I1', 'B1', '2026-01-12'],
          ], [{ sheet: '六来源账簿', rows: [
            ['分录ID', '金额', '发票ID'],
            ['L1', '60.00', 'I1'],
            ['L2', '20.00', ''],
          ] }]);
          await writeFinanceWorkbook('财务巡游-科目-2026-01.xlsx', '科目', [
            ['科目代码', '科目名称', '类别', '正常方向', '辅助核算'],
            ['1001', '库存现金', 'asset', 'debit', 'cash'],
            ['1122', '应收账款', 'asset', 'debit', 'receivable'],
            ['2202', '应付账款', 'liability', 'credit', 'payable'],
            ['4001', '实收资本', 'equity', 'credit', 'none'],
            ['6001', '主营业务收入', 'income', 'credit', 'none'],
            ['6601', '期间费用', 'expense', 'debit', 'none'],
          ]);
          await writeFinanceWorkbook('财务巡游-期初-2026-01.xlsx', '期初', [
            ['科目代码', '借方', '贷方', '对手方', '单据', '到期日'],
            ['1001', '1000.00', '0.00', '', '', ''],
            ['1122', '200.00', '0.00', '客户甲', 'INV-OPEN', '2026-01-20'],
            ['2202', '0.00', '300.00', '供应商乙', 'AP-OPEN', '2026-01-15'],
            ['4001', '0.00', '900.00', '', '', ''],
            ['6001', '0.00', '0.00', '', '', ''],
            ['6601', '0.00', '0.00', '', '', ''],
          ]);
          await writeFinanceWorkbook('财务巡游-凭证-2026-01.xlsx', '凭证', [
            ['凭证ID', '行ID', '日期', '科目代码', '借方', '贷方', '对手方', '单据', '到期日', '现金流', '过账证据'],
            ['V1', '1', '2026-01-05', '1122', '300.00', '0.00', '客户甲', 'INV-002', '2026-02-15', '', 'POSTED-V1-1'],
            ['V1', '2', '2026-01-05', '6001', '0.00', '300.00', '', '', '', '', 'POSTED-V1-2'],
            ['V2', '1', '2026-01-10', '1001', '120.00', '0.00', '', '', '', 'CF-RECEIPT', 'POSTED-V2-1'],
            ['V2', '2', '2026-01-10', '1122', '0.00', '120.00', '客户甲', 'INV-002', '2026-02-15', '', 'POSTED-V2-2'],
            ['V3', '1', '2026-01-12', '6601', '80.00', '0.00', '', '', '', '', 'POSTED-V3-1'],
            ['V3', '2', '2026-01-12', '1001', '0.00', '80.00', '', '', '', 'CF-EXPENSE', 'POSTED-V3-2'],
            ['V4', '1', '2026-01-18', '6601', '50.00', '0.00', '', '', '', '', 'POSTED-V4-1'],
            ['V4', '2', '2026-01-18', '2202', '0.00', '50.00', '供应商乙', 'AP-002', '2026-02-20', '', 'POSTED-V4-2'],
            ['V5', '1', '2026-01-25', '2202', '30.00', '0.00', '供应商乙', 'AP-002', '2026-02-20', '', 'POSTED-V5-1'],
            ['V5', '2', '2026-01-25', '1001', '0.00', '30.00', '', '', '', 'CF-SUPPLIER', 'POSTED-V5-2'],
          ]);
        }
        // Finance receives exactly its six workbooks; other packs never inherit finance business fixtures.
        if (otherUiSelected) testSources.push(sourcePath, textSourcePath);
        if (selected.some((source) => source.packId === 'construction-cost-cn' && source.scenario.uiSmoke)) {
          const constructionUiPath = path.join(directory, 'construction-ui-source.xlsx');
          const constructionUiWorkbook = new ExcelJS.Workbook();
          constructionUiWorkbook.addWorksheet('单位').addRows([
            ['code', 'dimension', 'baseUnit', 'numerator', 'denominator'],
            ['m', 'length', 'm', '1', '1'], ['工日', 'labor-time', '工日', '1', '1'],
          ]);
          await constructionUiWorkbook.xlsx.writeFile(constructionUiPath);
          testSources.push(constructionUiPath);
        }
        if (selected.some((source) => source.packId === 'forensic-accounting-cn' && source.scenario.uiSmoke)) {
          const forensicUiPath = path.join(directory, 'forensic-ui-source.xlsx');
          const forensicUiWorkbook = new ExcelJS.Workbook();
          forensicUiWorkbook.addWorksheet('对手方').addRows([
            ['partyId', 'displayName', 'relationship', 'nationalId', 'bankAccount'],
            ['SUB-UI', 'TEST-ONLY-UI-主体敏感名称', 'subject', 'UI-SENSITIVE-NATIONAL-ID-110101', 'UI-SENSITIVE-BANK-ACCOUNT-6222'],
          ]);
          await forensicUiWorkbook.xlsx.writeFile(forensicUiPath);
          testSources.push(forensicUiPath);
        }
        if (selected.some((source) => source.packId === 'audit-assurance-cn' && source.scenario.uiSmoke)) {
          const auditUiPath = path.join(directory, 'audit-ui-source.xlsx');
          const auditUiWorkbook = new ExcelJS.Workbook();
          auditUiWorkbook.addWorksheet('总体').addRows([
            ['populationId', 'id', 'bookAmount', 'auditedAmount', 'date', 'voucherNumber', 'counterparty', 'bankAccount', 'employeeName'],
            ['POP-REVENUE', 'REV-001', '1000', '1000', '2099-06-15', 'UI-Voucher-R1', 'UI-Counterparty-R1', 'UI-Bank-R1', 'UI-Employee-R1'],
            ['POP-REVENUE', 'REV-002', '2000', '1900', '2099-06-15', 'UI-Voucher-R2', 'UI-Counterparty-R2', 'UI-Bank-R2', 'UI-Employee-R2'],
            ['POP-REVENUE', 'REV-003', '3000', '3000', '2099-06-15', 'UI-Voucher-R3', 'UI-Counterparty-R3', 'UI-Bank-R3', 'UI-Employee-R3'],
            ['POP-REVENUE', 'REV-004', '4000', '3900', '2099-06-15', 'UI-Voucher-R4', 'UI-Counterparty-R4', 'UI-Bank-R4', 'UI-Employee-R4'],
            ['POP-REVENUE', 'REV-005', '5000', '5000', '2099-06-15', 'UI-Voucher-R5', 'UI-Counterparty-R5', 'UI-Bank-R5', 'UI-Employee-R5'],
            ['POP-REVENUE', 'REV-006', '6000', '6000', '2099-06-15', 'UI-Voucher-R6', 'UI-Counterparty-R6', 'UI-Bank-R6', 'UI-Employee-R6'],
            ['POP-RECEIVABLES', 'AR-001', '10000', '10000', '2099-06-15', 'UI-Voucher', 'UI-Counterparty', 'UI-Bank', 'UI-Employee'],
            ['POP-RECEIVABLES', 'AR-002', '20000', '19600', '2099-06-15', 'UI-Voucher-2', 'UI-Counterparty-2', 'UI-Bank-2', 'UI-Employee-2'],
            ['POP-RECEIVABLES', 'AR-003', '30000', '30000', '2099-06-15', 'UI-Voucher-3', 'UI-Counterparty-3', 'UI-Bank-3', 'UI-Employee-3'],
            ['POP-RECEIVABLES', 'AR-004', '40000', '40000', '2099-06-15', 'UI-Voucher-4', 'UI-Counterparty-4', 'UI-Bank-4', 'UI-Employee-4'],
          ]);
          auditUiWorkbook.addWorksheet('风险').addRows([
            ['id', 'area', 'assertions', 'inherentRisk', 'controlRisk', 'riskRuleId'],
            ['RISK-RECEIVABLES', 'receivables', 'existence', 'medium', 'low', 'RULE-RISK-TOUR-2099'],
          ]);
          auditUiWorkbook.addWorksheet('控制').addRows([
            ['id', 'area', 'assertion', 'controlId', 'populationSize', 'sampleSize', 'deviationCount', 'controlRuleId', 'source', 'reviewStatus'],
            ['TOC-REVENUE', 'revenue', 'occurrence', 'CONTROL-REVENUE', '100', '20', '1', 'RULE-CONTROL-TOUR-2099', 'TEST-ONLY-REVIEWED-NOT-AUDITING-STANDARD', 'verified'],
          ]);
          auditUiWorkbook.addWorksheet('程序').addRows([
            ['id', 'area', 'assertion', 'kind', 'populationId', 'status', 'procedureRuleId', 'evidenceSource', 'reviewStatus'],
            ['SP-AR-EXIST', 'receivables', 'existence', 'confirmation', 'POP-RECEIVABLES', 'performed', 'RULE-PROC-TOUR-2099', 'UI-EVIDENCE', 'verified'],
          ]);
          auditUiWorkbook.addWorksheet('调整').addRows([
            ['id', 'area', 'assertion', 'description', 'status', 'debitAccount', 'debitAccountName', 'creditAccount', 'creditAccountName', 'amount', 'source', 'reviewStatus'],
            ['AJE-REVENUE', 'revenue', 'occurrence', 'UI-ADJUSTMENT', 'proposed', '6001', 'UI-借', '1122', 'UI-贷', '100', 'TEST-ONLY-REVIEWED-NOT-AUDITING-STANDARD', 'verified'],
          ]);
          auditUiWorkbook.addWorksheet('底稿').addRows([
            ['id', 'area', 'assertion', 'title', 'sourceId', 'reviewStatus'],
            ['EVIDENCE-REVENUE', 'revenue', 'occurrence', 'UI-WORKPAPER', 'source-populations', 'verified'],
          ]);
          await auditUiWorkbook.xlsx.writeFile(auditUiPath);
          const auditFinalPath = path.join(directory, 'audit-ui-final-source.xlsx');
          const auditFinalWorkbook = new ExcelJS.Workbook();
          await auditFinalWorkbook.xlsx.readFile(auditUiPath);
          const finalRuleIds = new Map([
            ['RULE-RISK-TOUR-2099', 'RULE-RISK-SYNTHETIC-2099'], ['RULE-MAT-TOUR-2099', 'RULE-MAT-SYNTHETIC-2099'],
            ['RULE-SAMP-TOUR-2099', 'RULE-SAMP-SYNTHETIC-2099'], ['RULE-CONTROL-TOUR-2099', 'RULE-CONTROL-SYNTHETIC-2099'],
            ['RULE-PROC-TOUR-2099', 'RULE-PROC-SYNTHETIC-2099'],
          ]);
          for (const sheet of auditFinalWorkbook.worksheets) {
            sheet.eachRow((row) => row.eachCell((cell) => {
              if (typeof cell.value === 'string' && finalRuleIds.has(cell.value)) cell.value = finalRuleIds.get(cell.value);
            }));
          }
          await auditFinalWorkbook.xlsx.writeFile(auditFinalPath);
          const auditRevisionPath = path.join(directory, 'audit-ui-source-revised.xlsx');
          const auditRevisionWorkbook = new ExcelJS.Workbook();
          const populationSheet = auditUiWorkbook.getWorksheet('总体');
          const populationRows = [];
          populationSheet.eachRow((row, rowNumber) => {
            const values = Array.from({ length: 9 }, (_, index) => row.getCell(index + 1).value);
            if (rowNumber === 2) values[2] = '1100';
            populationRows.push(values);
          });
          auditRevisionWorkbook.addWorksheet('总体').addRows(populationRows);
          auditRevisionWorkbook.addWorksheet('底稿').addRows([
            ['id', 'area', 'assertion', 'title', 'sourceId', 'reviewStatus'],
            ['WP-UI-SOURCE-LATE', 'revenue', 'occurrence', 'UI-SOURCE-LATE-SECRET-晚到底稿', 'SOURCE-UI-LATE-EVIDENCE', 'verified'],
          ]);
          await auditRevisionWorkbook.xlsx.writeFile(auditRevisionPath);
          testSources.push(auditUiPath, auditRevisionPath, auditFinalPath);
        }
        if (selected.some((source) => source.packId === 'bid-cn' && source.scenario.uiSmoke)) {
          const bidPaths = {
            tender: path.join(directory, '采购要求.md'), qualification: path.join(directory, '资质材料.md'),
            response: path.join(directory, '响应与证据.xlsx'), quotation: path.join(directory, '报价明细.xlsx'),
            security: path.join(directory, '保证金登记.md'), signature: path.join(directory, '签章登记.md'), ca: path.join(directory, 'CA登记.md'),
            receipt: path.join(directory, '用户递交回执.md'), clarify: path.join(directory, '投标后澄清.md'),
            opening: path.join(directory, '独立开标记录.md'),
          };
          await Promise.all([
            fs.writeFile(bidPaths.tender, '# 本地授权采购要求\n资格、实质性、技术、商务、评分和递交期限以登记原文为准。\n', 'utf8'),
            fs.writeFile(bidPaths.qualification, '# 本地授权资质材料\n质量管理体系证书：LOCAL-QMS-2026。\n有效期至 2027-12-31。\n', 'utf8'),
            fs.writeFile(bidPaths.security, '# TEST-ONLY 用户登记保证金材料\n', 'utf8'),
            fs.writeFile(bidPaths.signature, '# TEST-ONLY 用户登记签章材料\n', 'utf8'),
            fs.writeFile(bidPaths.ca, '# TEST-ONLY 用户登记 CA 材料\n', 'utf8'),
            fs.writeFile(bidPaths.receipt, '# TEST-ONLY 用户提供的外部递交证据\n', 'utf8'),
            fs.writeFile(bidPaths.clarify, '# TEST-ONLY 投标后澄清问题\n', 'utf8'),
            fs.writeFile(bidPaths.opening, '# TEST-ONLY 独立开标记录\n本方开标行 Q-1，声明总额 100.00。\n', 'utf8'),
          ]);
          const responseWorkbook = new ExcelJS.Workbook();
          responseWorkbook.addWorksheet('响应').addRows([
            ['ID', '类别', '响应', '证据定位'],
            ['RESP-QUALIFICATION', '资格', '已登记质量管理体系证书及有效期', '资质材料证书段'],
            ['RESP-SUBSTANTIVE', '实质性', '已逐条登记实质性响应', '响应记录'],
            ['RESP-TECHNICAL', '技术', '设备连续运行技术响应见技术材料', '技术响应记录'],
            ['RESP-COMMERCIAL', '商务', '交付与验收响应见商务材料', '商务响应记录'],
          ]);
          await responseWorkbook.xlsx.writeFile(bidPaths.response);
          const quotationWorkbook = new ExcelJS.Workbook();
          quotationWorkbook.addWorksheet('报价').addRows([['ID', '数量', '单价', '声明合计'], ['Q-1', '2', '50.00', '100.00']]);
          quotationWorkbook.addWorksheet('报价预检').addRows([
            ['id', 'description', 'quantity', 'unitPrice', 'revision', 'declaredLineTotal', 'introducedByAddendumId'],
            ['Q-PREFLIGHT-SECRET', 'TEST-ONLY-BID-QUOTATION-SECRET', '2', '50.00', '1', '100.00', ''],
          ]);
          await quotationWorkbook.xlsx.writeFile(bidPaths.quotation);
          testSources.push(...Object.values(bidPaths));
        }
        for (const source of selected) {
          if (!source.scenario.prepareUiSources) continue;
          const prepared = await source.scenario.prepareUiSources(directory);
          if (!Array.isArray(prepared) || prepared.some((filePath) => typeof filePath !== 'string')) throw new Error(`${source.packId} 的 UI 来源准备钩子未返回文件路径数组`);
          testSources.push(...prepared);
        }
        if (selected.some((source) => source.packId === 'lawyer-cn' && source.scenario.uiSmoke)) {
          const { contractPath } = await writeLawyerContract(directory);
          testSources.push(contractPath);
        }
        const testSourcesByPack = Object.fromEntries(selected.map((source) => [
          source.packId,
          source.packId === 'lawyer-cn'
            ? testSources.filter((filePath) => path.basename(filePath) === '设备采购合同.docx')
            : source.packId === 'finance-cn'
              ? financeTestSources
              : testSources.filter((filePath) => !financeTestSources.includes(filePath)),
        ]));
        const testSingleSourcesByPack = financeUiSelected ? {
          'finance-cn': financeTestSources.find((filePath) => path.basename(filePath) === '财务巡游-科目-2026-01.xlsx'),
        } : {};
        const testSingleSourcesByControl = {
          ...(selected.some((source) => source.packId === 'ip-cn' && source.scenario.uiSmoke) ? {
            'ip-cn:left-image-source': path.join(directory, '左图样.png'),
            'ip-cn:right-image-source': path.join(directory, '右图样.jpg'),
          } : {}),
          ...(selected.some((source) => source.packId === 'lawyer-cn' && source.scenario.uiSmoke) ? {
            'lawyer-cn:contract-left-source': path.join(directory, '律师合同处置-左版.docx'),
            'lawyer-cn:contract-right-source': path.join(directory, '律师合同处置-右版.docx'),
          } : {}),
          ...(financeUiSelected ? {
            'finance-cn:source-revision-path': path.join(directory, '财务巡游-来源修订-2026-01.xlsx'),
          } : {}),
        };
        return {
          MYAGENT_PROFESSIONAL_PACK_TEST_SOURCES: JSON.stringify(testSources),
          MYAGENT_PROFESSIONAL_PACK_TEST_SOURCES_BY_PACK: JSON.stringify(testSourcesByPack),
          MYAGENT_PROFESSIONAL_PACK_TEST_SINGLE_SOURCES_BY_PACK: JSON.stringify(testSingleSourcesByPack),
          MYAGENT_PROFESSIONAL_PACK_TEST_SINGLE_SOURCES_BY_CONTROL: JSON.stringify(testSingleSourcesByControl),
        };
      },
    });
    const { evaluate, screenshot } = tour;
    const documentsDir = await fs.realpath(tour.documentsDir);
    const check = (name, value, detail) => tourCheck(results, name, value, detail);
    const waitFor = async (expression, label, attempts = 200) => {
      for (let index = 0; index < attempts; index += 1) {
        if (await evaluate(expression)) return;
        await sleep(150);
      }
      const body = await evaluate(`document.body.innerText.slice(0,12000)`).catch(() => '');
      throw new Error(`等待超时：${label}\n${body}\n门户事件：${JSON.stringify(portalEvents)}`);
    };
    const waitTask = async (id) => {
      let task;
      for (let index = 0; index < 500; index += 1) {
        task = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.find(t=>t.id===${JSON.stringify(id)}))`);
        if (task?.status === 'completed') return task;
        if (task?.status === 'awaiting_action') {
          const reviewId = task.checkpoint?.pendingReview?.reviewId;
          if (!reviewId) throw new Error(task.error || `${id} 等待非复核操作`);
          const reviewed = await evaluate(`window.electron.professionalPackReview({taskId:${JSON.stringify(id)},reviewId:${JSON.stringify(reviewId)},reason:'安装包人工复核'})`);
          if (!reviewed?.ok) {
            const failedReview = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.find(t=>t.id===${JSON.stringify(id)}))`);
            throw new Error(JSON.stringify({ reviewed, task: { id: failedReview?.id, status: failedReview?.status, error: failedReview?.error, failedStep: failedReview?.steps?.at(-1) } }));
          }
        } else if (['failed', 'cancelled', 'interrupted'].includes(task?.status)) {
          const failedStep = task.steps?.at(-1);
          throw new Error([task.error, failedStep?.key && `step=${failedStep.key}`, failedStep?.error].filter(Boolean).join(' | ') || `${id} ${task.status}`);
        }
        await sleep(100);
      }
      throw new Error(`任务未完成：${id} ${task?.status}`);
    };
    const runTask = async (expression) => {
      const started = await evaluate(expression);
      check('职业任务真实启动', started?.ok && started.taskId, started);
      return waitTask(started.taskId);
    };
    const active = async (packId) => evaluate(`window.electron.professionalPackActive(${JSON.stringify(packId)})`);
    const grant = async (packId, files) => evaluate(`window.electron.professionalPackGrantSources({packId:${JSON.stringify(packId)},files:${JSON.stringify(files)}})`);
    const openWorkspace = async (name) => {
      for (let index = 0; index < 30; index += 1) {
        await evaluate(`window.dispatchEvent(new CustomEvent('myagent-open-agent-tab',{detail:{tab:'signed-pack'}}));true`);
        await sleep(200);
        if (await evaluate(`document.querySelector('[data-testid="professional-pack-workspace-host"]')?.getAttribute('aria-label')===${JSON.stringify(`${name}工作区`)} && !document.querySelector('[data-testid="professional-pack-workspace-host"]')?.innerText.includes('职业包工作区声明无效')`)) return;
      }
      const body = await evaluate(`document.body.innerText.slice(0,12000)`).catch(() => '');
      throw new Error(`未打开签名工作区：${name}\n${body}`);
    };
    const closeDrawer = async () => {
      await evaluate(`document.querySelector('[data-testid="professional-task-workspace-dialog"] button[aria-label="关闭"]')?.click();document.querySelector('[data-gesture-drawer="settings"] button[aria-label="关闭"]')?.click();true`);
      await sleep(300);
    };
    const saveSample = async (key, sourcePath, fileName) => {
      const target = path.join(resolvedOutputDir, fileName);
      await fs.copyFile(sourcePath, target);
      samples[key] = target;
      return target;
    };

    await waitFor(`!!document.querySelector('[data-testid="app-titlebar-actions"]')`, '应用启动');
    await clickText(evaluate, '跳过');
    await sleep(250);
    await evaluate(`document.querySelector('button[aria-label="新对话"]')?.click();true`);
    await sleep(350);
    await evaluate(`window.dispatchEvent(new CustomEvent('myagent-open-agent-tab',{detail:{tab:'entitlement'}}));true`);
    await waitFor(`!!document.querySelector('[data-testid="pack-catalog-${selected[0].packId}"]')`, '真实职业包目录');
    const baseRoles = await evaluate(`window.electron.rolePacksList().then(items=>items.map(item=>item.id).sort())`);
    check('基础安装包只含基础角色', baseRoles.join(',') === 'code-reviewer,researcher', baseRoles);
    const deniedInstall = await evaluate(`window.electron.professionalPackInstall({packId:${JSON.stringify(selected[0].packId)}})`);
    check('未订阅不能取得票据或安装', deniedInstall.ok === false && ticketRequests === 0, deniedInstall);

    const deviceId = await evaluate(`window.electron.entitlementDeviceId()`);
    const activeStatuses = Object.fromEntries(selected.map((source) => [source.packId, 'active']));
    await clickText(evaluate, '导入许可证');
    await setNativeValue(evaluate, 'textarea[aria-label="许可证或激活码"]', JSON.stringify(license(deviceId, activeStatuses, 'initial')));
    await clickText(evaluate, '验证并启用');
    await waitFor(`window.electron.entitlementGetMany(${JSON.stringify(selected.map((source) => source.packId))}).then(items=>items.length===${selected.length}&&items.every(item=>item.active))`, '签名许可证激活');
    const installations = await Promise.all(selected.map(async (source) => {
      const releaseId = current.get(source.packId).manifest.releaseId;
      const installed = await evaluate(`window.electron.professionalPackInstall({packId:${JSON.stringify(source.packId)},releaseId:${JSON.stringify(releaseId)}})`);
      return { source, installed };
    }));
    for (const { source, installed } of installations) {
      check(`${source.packId} 从 HTTPS 门户验签安装`, installed.ok && installed.state.status === 'installed', installed);
    }
    const installedRoles = await evaluate(`window.electron.rolePacksList().then(items=>items.map(item=>item.id).sort())`);
    check('挂载后动态出现所有所选职业角色', selected.every((source) => installedRoles.includes(source.packId)), installedRoles);
    await screenshot('01-portal-installed');
    await closeDrawer();

    const runUpdateLifecycle = async (source, state, activeRelease) => {
      const { packId } = source;
      const [samePermissions, expanded] = updateReleases.get(packId);
      if (!samePermissions || !expanded || !state.historyTaskId || !state.historyFiles?.length || !state.historyHashes?.size || !state.revokeRelease || !state.expireRun) {
        throw new Error(`${packId} 声明了更新场景，却没有提供真实历史任务、成果、哈希及独立欠费/撤销状态`);
      }
      const historicalTask = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.find(t=>t.id===${JSON.stringify(state.historyTaskId)}))`);
      current.set(packId, samePermissions);
      let sameActive = await active(packId);
      let sameUpdate = { ok: true, state: sameActive, alreadyActive: true };
      if (sameActive?.origin?.releaseDigest !== samePermissions.manifest.releaseDigest) {
        sameUpdate = await evaluate(`window.electron.professionalPackUpdate({packId:${JSON.stringify(packId)},releaseId:${JSON.stringify(samePermissions.manifest.releaseId)}})`);
        sameActive = await active(packId);
      }
      check('相同权限可在线升级且旧任务仍固定源版本', sameUpdate.ok && sameActive?.origin?.version === samePermissions.manifest.version && historicalTask.origin.version === activeRelease.manifest.version, sameUpdate);
      if (state.verifyHistoricalOrigin) {
        const historicalResult = await state.verifyHistoricalOrigin(historicalTask);
        check('升级后旧任务按精确 origin 完成旧版动作', historicalResult.status === 'completed'
          && historicalResult.origin?.releaseDigest === historicalTask.origin.releaseDigest
          && historicalResult.origin?.version === historicalTask.origin.version, historicalResult);
      }
      current.set(packId, expanded);
      const awaiting = await evaluate(`window.electron.professionalPackUpdate({packId:${JSON.stringify(packId)},releaseId:${JSON.stringify(expanded.manifest.releaseId)}})`);
      check('权限扩大保持旧版并等待确认', awaiting.ok && awaiting.state.status === 'awaiting-permission' && awaiting.state.active.version === samePermissions.manifest.version, awaiting);
      const approved = await evaluate(`window.electron.professionalPackApproveUpdate({packId:${JSON.stringify(packId)},releaseId:${JSON.stringify(expanded.manifest.releaseId)}})`);
      check('显式确认后激活扩大权限版本', approved.ok && approved.state.active.version === expanded.manifest.version, approved);
      const rolledBack = await evaluate(`window.electron.professionalPackRollback({packId:${JSON.stringify(packId)},version:${JSON.stringify(activeRelease.manifest.version)}})`);
      check('完整回滚同时固定版本', rolledBack.ok && rolledBack.state.active.version === activeRelease.manifest.version && rolledBack.state.pinned === true, rolledBack);
      const beforePinnedTickets = ticketRequests;
      const pinned = await evaluate(`window.electron.professionalPackUpdate({packId:${JSON.stringify(packId)},releaseId:${JSON.stringify(expanded.manifest.releaseId)}})`);
      check('固定回滚版本不会被下一次更新升回', pinned.ok && pinned.state.active.version === activeRelease.manifest.version && ticketRequests === beforePinnedTickets, pinned);
      for (const [filePath, expectedHash] of state.historyHashes ?? []) {
        check('更新回滚不改变旧成果哈希', sha256(await fs.readFile(filePath)) === expectedHash);
      }
    };

    for (let index = 0; index < selected.length; index += 1) {
      const source = selected[index];
      const { packId, scenario } = source;
      check(scenario.selectionCheck || `${packId} 可在对话中独立选择`, await selectProfessionalPack(evaluate, packId));
      const activeRelease = await active(packId);
      activeReleases.set(packId, activeRelease);
      await openWorkspace(activeRelease.manifest.rolePack.name);
      await screenshot(`${String(index + 2).padStart(2, '0')}-${packId}-signed-workspace`);
      const context = {
        packId,
        source,
        release: current.get(packId),
        updateReleases: updateReleases.get(packId),
        activeRelease,
        evaluate,
        check,
        runTask,
        waitTask,
        screenshot,
        active,
        grant,
        documentsDir,
        saveSample,
        sha256,
      };
      if (scenario.uiSmoke) await scenario.uiSmoke(context);
      await closeDrawer();
      const state = await scenario.runBusiness(context) || {};
      scenarioStates.set(packId, state);
    }

    const updateSources = selected.filter((source) => source.scenario.updatePlan);
    const parallelUpdates = await Promise.all(updateSources.map(async (source, index) => {
      const { packId } = source;
      if (index === 0) {
        const failed = await evaluate(`window.electron.professionalPackUpdate({packId:${JSON.stringify(packId)},releaseId:'tour-missing-release'})`);
        return { source, failed };
      }
      const samePermissions = updateReleases.get(packId)[0];
      current.set(packId, samePermissions);
      const updated = await evaluate(`window.electron.professionalPackUpdate({packId:${JSON.stringify(packId)},releaseId:${JSON.stringify(samePermissions.manifest.releaseId)}})`);
      return { source, updated };
    }));
    for (const [index, result] of parallelUpdates.entries()) {
      const { source } = result;
      if (index === 0) {
        const retained = await active(source.packId);
        check('并发更新中单包失败保留旧版', result.failed?.ok === false && retained?.origin?.releaseDigest === activeReleases.get(source.packId)?.origin?.releaseDigest, result.failed);
      } else {
        check(`${source.packId} 并发更新不受其他包失败影响`, result.updated?.ok && result.updated.state.active.version === updateReleases.get(source.packId)[0].manifest.version, result.updated);
      }
    }
    for (const source of updateSources) {
      await runUpdateLifecycle(source, scenarioStates.get(source.packId), activeReleases.get(source.packId));
    }

    const lifecycleSources = selected.filter((source) => {
      const state = scenarioStates.get(source.packId);
      return state?.expireRun && state.revokeRelease && state.historyTaskId && state.historyFiles?.length;
    });
    const revokedPackIds = new Set();
    for (const lifecycleSource of lifecycleSources) {
      const packId = lifecycleSource.packId;
      const state = scenarioStates.get(packId);
      const peerSource = selected.find((source) => source.packId !== packId && !revokedPackIds.has(source.packId));
      const peerState = peerSource ? scenarioStates.get(peerSource.packId) : undefined;
      const expiredStatuses = { ...activeStatuses, [packId]: 'expired' };
      const expired = await evaluate(`window.electron.entitlementActivate(${JSON.stringify(JSON.stringify(license(deviceId, expiredStatuses, `${packId}-expired`)))},${JSON.stringify(packId)})`);
      const peerActive = peerSource ? await active(peerSource.packId) : undefined;
      if (peerSource) {
        check(`${packId} 可单独到期且其他包不受影响`, expired.code === packId && !expired.active && peerActive?.origin.packId === peerSource.packId, expired);
      } else {
        check(`${packId} 可单独到期`, expired.code === packId && !expired.active, expired);
      }
      const expiredRun = await state.expireRun();
      let historyRetained = true;
      for (const filePath of state.historyFiles) historyRetained = historyRetained && (await fs.stat(filePath)).size > 1000;
      check(`${packId} 欠费阻止新任务但保留历史成果`, expiredRun.ok === false && historyRetained, expiredRun);
      if (peerState?.afterPeerExpiry) {
        const peerTask = await peerState.afterPeerExpiry();
        check(`${packId} 欠费不影响 ${peerSource.packId} 新任务`, peerTask.status === 'completed');
        lifecycleSummary.peerExpiryRuns.push({ expired: packId, completed: peerSource.packId });
      }

      state.revokeRelease.item.revoked = true;
      current.set(packId, state.revokeRelease);
      const revoked = await evaluate(`window.electron.professionalPackUpdate({packId:${JSON.stringify(packId)},releaseId:${JSON.stringify(state.revokeRelease.manifest.releaseId)}})`);
      const revokedState = await evaluate(`window.electron.professionalPackStates().then(result=>result.states?.find(state=>state.packId===${JSON.stringify(packId)}))`);
      const revokedActive = await evaluate(`window.electron.professionalPackActive(${JSON.stringify(packId)}).then(()=> 'allowed').catch(error=>String(error))`);
      const rolesAfterRevoke = await evaluate(`window.electron.rolePacksList().then(items=>items.map(item=>item.id))`);
      check(`${packId} 撤销阻止新版、活动读取和角色选择`, revoked.ok === false && revokedState?.status === 'revoked' && revokedActive !== 'allowed' && !rolesAfterRevoke.includes(packId), { revoked, revokedState, revokedActive });
      current.delete(packId);
      const missingAfterRevoke = await evaluate(`window.electron.professionalPackUpdate({packId:${JSON.stringify(packId)}})`);
      const latchedAfterCatalogRemoval = await evaluate(`window.electron.professionalPackStates().then(result=>result.states?.find(state=>state.packId===${JSON.stringify(packId)}))`);
      const activeAfterCatalogRemoval = await evaluate(`window.electron.professionalPackActive(${JSON.stringify(packId)}).then(()=> 'allowed').catch(error=>String(error))`);
      check(`${packId} 撤销条目从目录消失后仍锁存并拒绝执行`, missingAfterRevoke.ok === false && latchedAfterCatalogRemoval?.status === 'revoked' && activeAfterCatalogRemoval !== 'allowed', { missingAfterRevoke, latchedAfterCatalogRemoval, activeAfterCatalogRemoval });
      const historicalTask = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.find(t=>t.id===${JSON.stringify(state.historyTaskId)}))`);
      let revokedHistoryRetained = Boolean(historicalTask?.result);
      for (const filePath of state.historyFiles) revokedHistoryRetained = revokedHistoryRetained && (await fs.stat(filePath)).size > 1000;
      check(`${packId} 撤销后历史任务和成果仍可读取`, revokedHistoryRetained);
      revokedPackIds.add(packId);
      lifecycleSummary.expiryAndRevocationPacks.push(packId);
    }

    const summary = {
      ok: true,
      selectedPacks: selected.map((source) => source.packId),
      outputDir: resolvedOutputDir,
      portal: 'local-https-signed-test-portal',
      lifecycle: lifecycleSummary,
      samples,
      results,
    };
    await fs.writeFile(path.join(resolvedOutputDir, 'PROFESSIONAL_PACK_DISTRIBUTION_TOUR.json'), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary, null, 2));
    await tour.close();
    tour = undefined;
    return summary;
  } catch (error) {
    console.error(error);
    throw error;
  } finally {
    if (tour) await tour.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    await fs.rm(portalFixture, { recursive: true, force: true });
  }
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === pathToFileURL(SCRIPT_PATH).href;
if (isMain) {
  const args = parseProfessionalPackTourArguments(process.argv.slice(2));
  await runProfessionalPacksTour(args);
}
