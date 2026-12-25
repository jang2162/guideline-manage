import { useEffect, useMemo, useRef, useState } from 'react';
import { Accordion, AccordionItem, Alert, Badge, Checkbox, CheckboxGroup, Text } from '@develma/ui';
import { useT } from '../i18n.tsx';
import type { LocalData } from '../pick-local.ts';
import { createPick, itemKey, offBoard, type PickData, type Step } from '../pick-state.ts';
import { Board, Confirm, cardId } from './Board.tsx';
import { LocalForm } from './Local.tsx';
import { DiffDialog, PickDone, PickShell, type FormPage } from './PickShell.tsx';

const AGENTS = ['claude', 'codex', 'opencode'];

/** 프로젝트에 받을 블록을 고른다: 단계마다 칸 보드, 마지막에 확인. */
function ProjectForm({ page, data, onDone }: { page: FormPage; data: PickData; onDone: (message: string) => void }) {
  const t = useT();
  const pick = useMemo(() => createPick(data, t), [data, t]);
  const { project, fixedKnown } = data;
  const [state, act] = useState(pick.initial);
  const [cat, setCat] = useState<string | null>(null);
  const [agents, setAgents] = useState(AGENTS);
  const [force, setForce] = useState(false);
  const [diff, setDiff] = useState<{ keys: string[]; title: string } | null>(null);
  // 펼친 「파일별로 고르기」. 카드를 옮기거나 단계를 오가도 남는다.
  const [open, setOpen] = useState<Set<string>>(new Set());
  const moved = useRef<string | null>(null);
  // 옮긴 카드는 다른 칸에 새로 그려진다. 키보드로 이어서 다룰 수 있게 그 카드에 초점을 둔다.
  useEffect(() => {
    if (moved.current) document.getElementById(cardId(moved.current))?.focus();
    moved.current = null;
  }, [state]);

  const chosen = pick.chosenUnits(state);
  const fixed = pick.requiredNow(state);
  const actions = pick.actions(state);
  const needForce = !project.isNew && (!project.gitRepo || project.dirty);

  const goneList = (step: Step) => {
    const gone = data.items.filter(i => offBoard(i) && pick.stepItems(step).includes(i));
    return gone.length > 0 && (
      <Accordion defaultExpandedKeys={['gone']}>
        <AccordionItem id="gone" title={<>{t('web.client.orphan')} <Badge>{gone.filter(i => state.choices[itemKey(i)].checked).length}/{gone.length}</Badge></>}>
          <ul className="files-pick">
            {gone.map(i => (
              <li key={itemKey(i)}>
                <Checkbox isSelected={state.choices[itemKey(i)].checked} isDisabled={i.state === 'blocked'} onChange={v => act(s => pick.set(s, [i], 'checked', v))}>{i.id}</Checkbox>
                {pick.itemCategories(i).length > 0 && <Text size="sm" color="muted">{pick.itemCategories(i).join(', ')}</Text>}
                <Badge color={pick.stateColor(i)}>{pick.stateText(i)}</Badge>
                {actions.remove.includes(i) && <Badge color="danger">{t('web.client.remove')}</Badge>}
                <Text size="sm" color="muted">{t('web.client.uncheckDeletes')}</Text>
                {i.reason && <Text size="sm" color="warn">{i.reason}</Text>}
              </li>
            ))}
          </ul>
        </AccordionItem>
      </Accordion>
    );
  };

  return (
    <>
      <PickShell
        page={page} onDone={onDone} onReset={() => act({ ...pick.initial, notes: [] })} hasStep={pick.hasStep} notes={state.notes}
        describe={s => {
          const f = pick.unitsIn(fixed, s).length;
          const d = pick.unitsIn(chosen, s).length - f;
          if (s === 'confirm') return undefined;
          return [f > 0 && `${t('web.client.tier.fixed')} ${f}`, d > 0 && `${t('web.client.tier.default')} ${d}`].filter(Boolean).join(' · ') || undefined;
        }}
        summary={(['add', 'update', 'remove'] as const).filter(k => actions[k].length).map(k => t(`web.client.summary.${k}`, { n: actions[k].length })).join(' · ') || t('web.client.summary.none')}
        submit={{
          label: actions.remove.length ? t('web.client.submitWithRemove', { n: actions.remove.length }) : t('web.client.submit'), danger: actions.remove.length > 0,
          body: () => ({ choices: state.choices, force, required: fixed, ...(project.isNew ? { chosen: { agents } } : {}) }),
        }}
        head={(
          <>
            {project.isNew && (
              <div className="chips"><Text id="agents-label" size="sm" weight="semibold">{t('web.form.agents')}</Text><CheckboxGroup aria-labelledby="agents-label" orientation="horizontal" value={agents} onChange={setAgents}>{AGENTS.map(a => <Checkbox key={a} value={a}>{a}</Checkbox>)}</CheckboxGroup></div>
            )}
            {needForce && (
              <Alert color="warn">
                <p>{t(project.gitRepo ? 'web.form.dirty' : 'web.form.notGit')} {t('web.form.mayMix')}</p>
                <Checkbox isSelected={force} onChange={setForce}>{t('web.form.force')}</Checkbox>
              </Alert>
            )}
          </>
        )}
      >
        {step => (step === 'confirm' ? <Confirm pick={pick} state={state} changes={actions} /> : (
          <>
            <Board
              key={step} {...{ step, cat, setCat, state, pick, act, fixedKnown, open }}
              onOpen={(unit, on) => setOpen(prev => { const next = new Set(prev); if (on) next.add(unit); else next.delete(unit); return next; })}
              onMove={(unit, to) => { moved.current = unit; act(s => pick.move(s, unit, to)); }}
              onDiff={(keys, name) => setDiff({ keys, title: name })}
            />
            {goneList(step)}
          </>
        ))}
      </PickShell>
      <DiffDialog id={page.id} open={diff} onClose={() => setDiff(null)} />
    </>
  );
}

/** `guideline pick` 이 여는 고르기 폼. 개인 폼(--local)이면 켜고 끄는 목록이다. */
export function Pick({ data, ...page }: FormPage & { data: PickData | LocalData }) {
  const t = useT();
  const closed = data.status === 'pending' ? '' : t('web.client.closed');
  const [done, setDone] = useState('');
  if (done || closed) return <PickDone page={page} message={done || closed} focus={Boolean(done)} />;
  return data.mode === 'personal' ? <LocalForm page={page} data={data as LocalData} onDone={setDone} /> : <ProjectForm page={page} data={data} onDone={setDone} />;
}
