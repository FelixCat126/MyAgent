import { describe, expect, it } from 'vitest';
import { DESKTOP_SLASH_COMMANDS, matchDesktopSlashCommands } from './registry';

describe('desktop agent slash command registry', () => {
  it('lists all 13 commands covering all 4 professional packs and workspace jump on bare "/"', () => {
    const all = matchDesktopSlashCommands('/');
    expect(all.length).toBe(DESKTOP_SLASH_COMMANDS.length);
    expect(all.length).toBeGreaterThanOrEqual(13);
    const categories = new Set(all.map((c) => c.category));
    expect(categories.has('知识产权')).toBe(true);
    expect(categories.has('医学循证')).toBe(true);
    expect(categories.has('法律实务')).toBe(true);
    expect(categories.has('财税专家')).toBe(true);
    expect(categories.has('工作区')).toBe(true);
  });

  it('matches Chinese triggers and English aliases and ignores normal multi-word text', () => {
    expect(matchDesktopSlashCommands('/专利').some((c) => c.id === 'ip-patent-draft')).toBe(true);
    expect(matchDesktopSlashCommands('/fto').some((c) => c.id === 'ip-fto')).toBe(true);
    expect(matchDesktopSlashCommands('/年终奖').some((c) => c.id === 'fin-iit')).toBe(true);
    expect(matchDesktopSlashCommands('/paper').some((c) => c.id === 'med-paper-read')).toBe(true);
    expect(matchDesktopSlashCommands('/2N').some((c) => c.id === 'law-labor')).toBe(true);

    expect(matchDesktopSlashCommands('普通对话消息')).toEqual([]);
    expect(matchDesktopSlashCommands('/专利 请帮我起草')).toEqual([]);
  });
});
