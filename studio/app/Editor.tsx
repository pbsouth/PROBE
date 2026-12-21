import { useEffect, useRef, useState } from 'react';
import { api, DIFFICULTIES, shortDate, THEMES, type Checks, type Prompt, type PromptDetail } from './api';
import { CheckBadge, KindBadge, StatusBadge, useAsk, useJob, useToast } from './ui';

/** The form keeps everything as text while typing; the server turns it back into numbers and lists. */
type Form = Record<string, string> & { items?: never };
type ItemForm = { name: string; aliases: string; value: string };

const splitList = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

function toForm(p: Prompt): { form: Form; items: ItemForm[] } {
  const form: Record<string, string> = {};
  for (const [k, v] of Object.entries(p)) {
    if (k === 'items') continue;
    form[k] = Array.isArray(v) ? v.join(', ') : v === undefined ? '' : String(v);
  }
  const items = (p.items ?? []).map((i) => ({ name: i.name, aliases: i.aliases.join(', '), value: i.value ?? '' }));
  return { form: form as Form, items };
}

function toPayload(kind: string, form: Form, items: ItemForm[], original: Prompt) {
  if (kind === 'estimate') return { ...form };
  return {
    ...form,
    noise: splitList(form.noise ?? ''),
    items: items.map((it, i) => ({ ...original.items?.[i], name: it.name, aliases: splitList(it.aliases), value: it.value || undefined })),
  };
}

export function Editor({ promptRef, onClose, onChanged, onOpen }: {
  promptRef: string;
  onClose: () => void;
  onChanged: () => void;
  onOpen: (ref: string) => void;
}) {
  const toast = useToast();
  const ask = useAsk();
  const [detail, setDetail] = useState<PromptDetail | null>(null);
  const [form, setForm] = useState<Form>({} as Form);
  const [items, setItems] = useState<ItemForm[]>([]);
  const [checks, setChecks] = useState<Checks>({ problems: [], missingNames: [] });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const checkTimer = useRef<number>();
  // The form as it is now, for a save to compare with what it sent.
  const latest = useRef({ form, items });
  latest.current = { form, items };
  // The drawer takes keyboard focus while it is open and gives it back when it closes.
  const drawer = useRef<HTMLElement>(null);
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    drawer.current?.focus();
    return () => before?.focus();
  }, []);
  const factJob = useJob(async (job) => {
    setDetail(await api<PromptDetail>('GET', `/api/prompts/${promptRef}`));
    onChanged();
    if (!job.ok) toast({ text: job.lines.filter((l) => l.trim()).at(-1) ?? 'Check finished with a problem.', tone: 'bad' });
  }, 'verify', (job) => job.args.includes(promptRef));

  useEffect(() => {
    setDetail(null);
    api<PromptDetail>('GET', `/api/prompts/${promptRef}`).then((d) => {
      setDetail(d);
      const f = toForm(d.prompt);
      setForm(f.form);
      setItems(f.items);
      setChecks({ problems: d.problems, missingNames: d.missingNames });
      setDirty(false);
    }).catch((e) => { toast({ text: e.message, tone: 'bad' }); onClose(); });
  }, [promptRef, toast, onClose]);

  useEffect(() => {
    if (!detail || !dirty) return;
    window.clearTimeout(checkTimer.current);
    checkTimer.current = window.setTimeout(() => {
      api<Checks>('POST', `/api/prompts/${promptRef}/check`, { prompt: toPayload(detail.kind, form, items, detail.prompt) }).then(setChecks).catch(() => {});
    }, 350);
  }, [form, items, dirty, detail, promptRef]);

  useEffect(() => {
    // A dialog over the drawer handles its own Escape.
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.dialog')) close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  async function close() {
    if (dirty && !(await ask({ title: 'Discard your changes?', body: 'This prompt has edits that are not saved.', confirm: 'Discard', danger: true }))) return;
    onClose();
  }

  const set = (k: string, v: string) => { setForm((f) => ({ ...f, [k]: v }) as Form); setDirty(true); };
  const setItem = (i: number, k: keyof ItemForm, v: string) => { setItems((list) => list.map((it, n) => (n === i ? { ...it, [k]: v } : it))); setDirty(true); };

  const save = async () => {
    if (!detail) return;
    setSaving(true);
    try {
      const sent = toPayload(detail.kind, form, items, detail.prompt);
      const next = await api<PromptDetail>('PUT', `/api/prompts/${promptRef}`, { prompt: sent, addNames: true });
      setDetail(next);
      // Anything typed while the save was on its way is not saved yet.
      setDirty(JSON.stringify(toPayload(detail.kind, latest.current.form, latest.current.items, detail.prompt)) !== JSON.stringify(sent));
      onChanged();
      toast({ text: checks.missingNames.length ? `Saved, and added ${checks.missingNames.join(', ')} to the lexicon.` : 'Saved.' });
    } catch (e) {
      toast({ text: (e as Error).message, tone: 'bad' });
    } finally {
      setSaving(false);
    }
  };

  const retire = async () => {
    const why = await ask({ title: 'Retire this prompt?', body: 'It leaves rotation for good and is swapped out of any day it is on. Players who saw it keep it in their history.', input: 'Why? (e.g. too obscure)', confirm: 'Retire', danger: true });
    if (!why) return;
    try {
      const { swapped } = await api<{ swapped: { date: string; in: string }[] }>('POST', `/api/prompts/${promptRef}/retire`, { why });
      onChanged();
      toast({ text: swapped.length ? `Retired, and replaced on ${swapped.map((s) => shortDate(s.date)).join(', ')}.` : 'Retired.' });
      onClose();
    } catch (e) {
      toast({ text: (e as Error).message, tone: 'bad' });
    }
  };

  const rewrite = async () => {
    const why = await ask({ title: 'Retire and rewrite?', body: 'Players have seen this prompt, so it cannot change. This retires it and opens an editable copy with a new ref.', input: 'What needs fixing?', confirm: 'Make a copy' });
    if (!why) return;
    try {
      const { ref } = await api<{ ref: string }>('POST', `/api/prompts/${promptRef}/rewrite`, { why });
      onChanged();
      onOpen(ref);
    } catch (e) {
      toast({ text: (e as Error).message, tone: 'bad' });
    }
  };

  const ro = !!detail?.locked || detail?.retired !== undefined;
  const qMax = detail?.kind === 'rank' ? 80 : 110;
  const field = (k: string, label: string, opts: { type?: string; hint?: string; max?: number } = {}) => (
    <label className="field">
      <span>{label}{opts.max ? <em className={(form[k]?.length ?? 0) > opts.max ? 'over' : ''}>{form[k]?.length ?? 0} / {opts.max}</em> : opts.hint ? <em>{opts.hint}</em> : null}</span>
      <input className="input" type={opts.type ?? 'text'} step="any" value={form[k] ?? ''} disabled={ro} onChange={(e) => set(k, e.target.value)} />
    </label>
  );
  const select = (k: string, label: string, options: string[]) => (
    <label className="field">
      <span>{label}</span>
      <select className="input" value={form[k] ?? ''} disabled={ro} onChange={(e) => set(k, e.target.value)}>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );

  const slider = () => {
    const a = Number(form.answer); const lo = Number(form.min); const hi = Number(form.max);
    if (!(a > 0 && lo > 0 && hi > lo)) return null;
    const t = Math.min(1, Math.max(0, Math.log(a / lo) / Math.log(hi / lo)));
    return (
      <div className="field">
        <span>Where the answer sits on the slider <em>{Math.round(t * 100)}% along</em></span>
        <div className="slider"><b /><i style={{ left: `${t * 100}%` }} /></div>
        <div className="row muted" style={{ justifyContent: 'space-between', fontSize: 12 }}><span>{form.min}</span><span>middle</span><span>{form.max}</span></div>
      </div>
    );
  };

  return (
    <>
      <div className="scrim" onClick={close} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Edit prompt" tabIndex={-1} ref={drawer}>
        <div className="drawer-head">
          <div>
            <div className="meta" style={{ marginBottom: 6 }}>
              {detail && <KindBadge kind={detail.kind} />}
              <span className="ref">{promptRef}</span>
              {detail?.retired !== undefined && <StatusBadge status="retired" />}
            </div>
            <h2>{detail?.prompt.question ?? 'Loading'}</h2>
          </div>
          <button type="button" className="btn ghost small" onClick={close} aria-label="Close">Close</button>
        </div>
        {detail && (
          <div className="drawer-body">
            {detail.locked && <div className="notice">{detail.locked}</div>}
            {detail.retired !== undefined && <div className="notice bad">Retired{detail.retired ? `: ${detail.retired}` : ''}.</div>}
            {detail.uses.length > 0 && (
              <div className="meta">{detail.uses.map((u) => <span key={u.date} className="badge">{u.as === 'played' ? 'Played' : u.as === 'today' ? 'Today' : 'Scheduled'} {shortDate(u.date)}</span>)}</div>
            )}

            {field('question', 'Question players see', { max: qMax })}
            {field('qualifier', 'Exact measure (reviewers only)', { max: detail.kind === 'rank' ? 39 : undefined })}
            <div className="grid3">
              {select('theme', 'Theme', THEMES)}
              {select('difficulty', 'Difficulty', DIFFICULTIES)}
              {detail.kind === 'rank' ? select('category', 'Answer category', detail.options.categories) : field('unit', 'Unit')}
            </div>

            {detail.kind === 'rank' ? (
              <>
                <div className="field">
                  <span>The five, in order <em>name, other spellings, value shown after</em></span>
                  <div className="items">
                    {items.map((it, i) => (
                      <div className="item-row" key={i}>
                        <span className="muted">{i + 1}</span>
                        <input className="input" value={it.name} disabled={ro} onChange={(e) => setItem(i, 'name', e.target.value)} aria-label={`Answer ${i + 1}`} />
                        <input className="input" value={it.aliases} disabled={ro} placeholder="Other spellings" onChange={(e) => setItem(i, 'aliases', e.target.value)} aria-label={`Spellings ${i + 1}`} />
                        <input className="input" value={it.value} disabled={ro} placeholder="Value" onChange={(e) => setItem(i, 'value', e.target.value)} aria-label={`Value ${i + 1}`} />
                      </div>
                    ))}
                  </div>
                </div>
                <div className="grid2">
                  {field('unit', 'Unit for values')}
                  {field('noise', 'Words a guess may drop', { hint: 'comma separated' })}
                </div>
              </>
            ) : (
              <>
                <div className="grid3">
                  {field('answer', 'Answer', { type: 'number' })}
                  {field('min', 'Slider low end', { type: 'number' })}
                  {field('max', 'Slider high end', { type: 'number' })}
                </div>
                <div className="grid3">{field('decimals', 'Decimals in a guess', { type: 'number' })}</div>
                {slider()}
              </>
            )}

            <div className="grid2">
              {field('source', 'Source')}
              {field('asOf', 'Facts as of')}
            </div>

            <section className="panel" style={{ padding: 14, display: 'grid', gap: 10, boxShadow: 'none' }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div className="row"><strong>Fact check</strong><CheckBadge state={detail.checkState} /></div>
                {detail.retired === undefined && !detail.locked && (
                  <button type="button" className="btn small" disabled={factJob.running || dirty} title={dirty ? 'Save first' : ''}
                    onClick={() => factJob.start('/api/verify', { refs: [promptRef], force: true }).catch((e) => toast({ text: (e as Error).message, tone: 'bad' }))}>
                    {factJob.running ? 'Checking' : detail.factCheck ? 'Check again' : 'Check now'}
                  </button>
                )}
              </div>
              {factJob.running && <div className="muted">Claude is researching this prompt on the web. This usually takes under two minutes.</div>}
              {!factJob.running && !detail.factCheck && <div className="muted">Not checked yet. Live deploys need every prompt in the week to pass.</div>}
              {!factJob.running && detail.factCheck && (
                <>
                  {detail.checkState === 'stale' && <div className="notice">Edited since this check, so it needs checking again.</div>}
                  <div>{detail.factCheck.summary}</div>
                  {([['Answer', detail.factCheck.answer], ['Units', detail.factCheck.units], ['Slider', detail.factCheck.slider]] as const).map(([label, part]) => (
                    <div key={label} style={{ display: 'grid', gridTemplateColumns: '64px 1fr', gap: 8 }}>
                      <span className={`badge ${part.ok ? 'good' : 'bad'}`} style={{ justifySelf: 'start' }}>{label}</span>
                      <span className="muted" style={{ fontSize: 13 }}>
                        {part.note}
                        {'correct' in part && part.correct && <><br /><strong>Correct: </strong>{part.correct}</>}
                        {'suggestion' in part && part.suggestion && <><br /><strong>Suggested: </strong>{part.suggestion}</>}
                      </span>
                    </div>
                  ))}
                  {detail.factCheck.sources.length > 0 && (
                    <div className="muted" style={{ fontSize: 12, display: 'grid', gap: 2 }}>
                      {detail.factCheck.sources.slice(0, 5).map((s) => <a key={s} href={s} target="_blank" rel="noreferrer" style={{ overflowWrap: 'anywhere' }}>{s}</a>)}
                    </div>
                  )}
                  <div className="muted" style={{ fontSize: 12 }}>Checked {new Date(detail.factCheck.at).toLocaleString()}</div>
                </>
              )}
            </section>

            {!ro && checks.problems.length > 0 && (
              <div className="notice bad"><strong>Fix before saving</strong><ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{checks.problems.map((p) => <li key={p}>{p}</li>)}</ul></div>
            )}
            {!ro && checks.missingNames.length > 0 && !checks.problems.length && (
              <div className="notice info">Saving also adds {checks.missingNames.join(', ')} to the {form.category} lexicon, so the game recognises them.</div>
            )}
            {!ro && dirty && !checks.problems.length && <div className="notice good">Checks pass.</div>}
          </div>
        )}
        {detail && (
          <div className="drawer-foot">
            <div className="row">
              {detail.retired === undefined && (detail.locked ? (
                <button type="button" className="btn" onClick={rewrite}>Retire and rewrite</button>
              ) : (
                <button type="button" className="btn danger" onClick={retire}>Retire</button>
              ))}
            </div>
            {!ro && (
              <div className="row">
                <button type="button" className="btn ghost" onClick={close}>Cancel</button>
                <button type="button" className="btn primary" onClick={save} disabled={!dirty || saving || checks.problems.length > 0}>{saving ? 'Saving' : 'Save'}</button>
              </div>
            )}
          </div>
        )}
      </aside>
    </>
  );
}
