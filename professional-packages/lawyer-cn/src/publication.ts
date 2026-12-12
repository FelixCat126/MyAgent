type EngineRecord = Record<string, any>;

const SHA256 = /^[a-f0-9]{64}$/;

/** A publication receipt must account for every planned file, including manifest and ZIP. */
export function exactPublicationArtifacts(value: unknown, plan: EngineRecord, label: string): EngineRecord[] {
  const entries = plan?.archive?.entries;
  const manifestName = plan?.archive?.manifest?.name;
  const archiveName = plan?.archive?.name;
  if (!Array.isArray(entries) || entries.some((entry: unknown) => typeof (entry as EngineRecord)?.name !== 'string' || !(entry as EngineRecord).name)
    || typeof manifestName !== 'string' || !manifestName || typeof archiveName !== 'string' || !archiveName) {
    throw new Error(`${label}交付计划缺少完整成果清单`);
  }
  const expectedNames = [...entries.map((entry: EngineRecord) => entry.name as string), manifestName, archiveName];
  const expected = new Set(expectedNames);
  if (expected.size !== expectedNames.length) throw new Error(`${label}交付计划包含重复成果名称`);
  if (!Array.isArray(value) || !value.length) throw new Error(`${label}发布回执没有实际成果文件`);

  const seen = new Set<string>();
  const artifacts = value.map((artifact: unknown): EngineRecord => {
    if (!artifact || typeof artifact !== 'object' || Array.isArray(artifact)) {
      throw new Error(`${label}发布回执包含无效实际文件`);
    }
    const artifactRecord = artifact as EngineRecord;
    if (typeof artifactRecord.name !== 'string' || !artifactRecord.name
      || typeof artifactRecord.path !== 'string' || !artifactRecord.path.trim() || /[\u0000-\u001f]/.test(artifactRecord.path)
      || typeof artifactRecord.type !== 'string' || !artifactRecord.type.trim()
      || !Number.isSafeInteger(artifactRecord.size) || artifactRecord.size < 0
      || typeof artifactRecord.sha256 !== 'string' || !SHA256.test(artifactRecord.sha256)) {
      throw new Error(`${label}发布回执包含无效文件名称、路径、大小、类型或 SHA-256`);
    }
    if (!expected.has(artifactRecord.name)) throw new Error(`${label}发布回执包含计划外成果：${artifactRecord.name}`);
    if (seen.has(artifactRecord.name)) throw new Error(`${label}发布回执包含重复成果：${artifactRecord.name}`);
    seen.add(artifactRecord.name);
    return artifactRecord;
  });
  for (const name of expectedNames) {
    if (!seen.has(name)) throw new Error(`${label}发布回执缺少计划成果：${name}`);
  }
  if (artifacts.length !== expectedNames.length) throw new Error(`${label}发布回执必须精确覆盖全部计划成果`);
  return artifacts;
}
