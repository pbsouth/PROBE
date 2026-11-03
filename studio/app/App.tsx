import { useCallback, useEffect, useState } from 'react';
import { api, shortDate, type Overview } from './api';
import { Archive } from './Archive';
import { Deploy } from './Deploy';
import { Editor } from './Editor';
import { Prompts } from './Prompts';
import { Review } from './Review';
import { useToast } from './ui';
import { Week } from './Week';

type Section = 'review' | 'week' | 'prompts' | 'archive' | 'deploy';
const SECTIONS: [Section, string][] = [['review', 'Review'], ['week', 'Week'], ['prompts', 'Prompts'], ['archive', 'Archive'], ['deploy', 'Deploy']];

export function App() {
  const toast = useToast();
  const [section, setSection] = useState<Section>(() => (sessionStorage.getItem('studio-section') as Section) || 'review');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  const reload = useCallback((refreshLive = false) => {
    api<Overview>('GET', `/api/overview${refreshLive ? '?refresh=1' : ''}`).then(setOverview).catch((e) => toast({ text: e.message, tone: 'bad' }));
  }, [toast]);

  useEffect(() => { reload(true); }, [reload]);
  useEffect(() => { sessionStorage.setItem('studio-section', section); }, [section]);
  useEffect(() => {
    const onFocus = () => reload();
    window.addEventListener('focus', onFocus);
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const n = Number(e.key);
      if (n >= 1 && n <= SECTIONS.length) { e.preventDefault(); setSection(SECTIONS[n - 1]![0]); }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('focus', onFocus); window.removeEventListener('keydown', onKey); };
  }, [reload]);

  const changed = useCallback(() => { reload(); setVersion((v) => v + 1); }, [reload]);
  const closeEditor = useCallback(() => setEditing(null), []);

  const ahead = overview?.days.filter((d) => !d.locked) ?? [];
  const live = ahead.filter((d) => d.status === 'live').length;
  const notLive = ahead.length - live;
  const ideasToReview = overview ? Object.values(overview.ideas.new ?? {}).reduce((a, b) => a + b, 0) : 0;
  const promptsToReview = overview?.review?.prompts ?? 0;
  const counts: Record<Section, string> = {
    review: overview ? String(ideasToReview + promptsToReview) : '',
    week: overview ? `${ahead.filter((d) => d.status !== 'empty').length}/${ahead.length}` : '',
    prompts: overview ? `${overview.pool.ranks + overview.pool.estimates} in pool` : '',
    archive: overview?.archive ? `${overview.archive.days} days` : '',
    deploy: notLive ? `${notLive} pending` : '',
  };
  const lastLive = [...ahead].reverse().find((d) => d.status === 'live');

  return (
    <div className="shell">
      <nav className="side" aria-label="Sections">
        <div className="titlebar" aria-hidden="true" />
        <div className="brand">
          <span className="brand-mark">P</span>
          <span>PROBE Studio<small>probedaily.com</small></span>
        </div>
        {SECTIONS.map(([id, label]) => (
          <button key={id} type="button" className="nav" aria-current={section === id ? 'page' : undefined} onClick={() => setSection(id)}>
            {label}<span className="count">{counts[id]}</span>
          </button>
        ))}
        <div className="side-foot">
          {overview ? (
            <>
              <span>{notLive === 0 ? `All ${ahead.length} days ahead are live.` : `${live} of ${ahead.length} days ahead are live.`}</span>
              <span>{lastLive ? `Live through ${shortDate(lastLive.date)}.` : 'No future day is live yet.'}</span>
              <span>{overview.pool.days > 0 ? `About ${overview.pool.days} days of approved prompts in the pool.` : 'No approved prompts yet: say yes to some in Review.'}</span>
              {!overview.live.ok && <span style={{ color: 'var(--bad)' }}>Live site unreadable.</span>}
            </>
          ) : <span>Loading</span>}
        </div>
      </nav>
      <main className="main">
        {!overview ? <div className="page muted">Loading</div>
          : section === 'review' ? <Review onCounts={() => reload()} openPrompt={setEditing} counts={{ ideas: ideasToReview, prompts: promptsToReview }} version={version} />
            : section === 'week' ? <Week overview={overview} setOverview={setOverview} openPrompt={setEditing} />
              : section === 'prompts' ? <Prompts openPrompt={setEditing} version={version} />
                : section === 'archive' ? <Archive overview={overview} openPrompt={setEditing} />
                  : <Deploy overview={overview} reload={reload} />}
      </main>
      {editing && <Editor key={editing} promptRef={editing} onClose={closeEditor} onChanged={changed} onOpen={setEditing} />}
    </div>
  );
}
