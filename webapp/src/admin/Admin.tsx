import { useEffect, useState } from 'react';
import { signInWithEmailAndPassword, onAuthStateChanged } from 'firebase/auth';
import { collection, collectionGroup, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import { ADMIN_EMAIL, connect } from '../firebase';
import { toCsv } from '../logic';
import { AGENT_MODE, recruitmentCapacity, type PublicConfig, type Surveys } from '../study/data';
import { Button, Card } from '../study/ui';
import { prepareRecruitment } from '../study/recruitment.mjs';
import recruitmentPlan from '../../content/recruitment-plan.json';
import { balance, conditionAtRound, initialRows, participantRows, trialRows, type Key, type Row } from './export';

const { auth, db } = connect('admin');

function download(name: string, rows: Record<string, unknown>[]) {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `${name}_${new Date().toISOString().slice(0, 10)}.csv` });
  a.click();
  URL.revokeObjectURL(url);
}

export default function Admin() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  useEffect(() => onAuthStateChanged(auth, (u) => setSignedIn(!!u)), []);

  if (signedIn === null) return <main><Card><p>불러오는 중…</p></Card></main>;
  if (!signedIn)
    return (
      <main>
        <Card>
          <h1>연구자 로그인</h1>
          <label className="field">비밀번호 (ADMIN_LOGIN.txt)
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <Button disabled={!password} onClick={() => signInWithEmailAndPassword(auth, ADMIN_EMAIL, password)}>로그인</Button>
        </Card>
      </main>
    );
  return <Dashboard />;
}

function Dashboard() {
  const [data, setData] = useState<{ ps: Row[]; key: Key; surveys: Surveys } | null>(null);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [includeTest, setIncludeTest] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [recruitmentError, setRecruitmentError] = useState('');
  const [target, setTarget] = useState(recruitmentPlan.defaultParticipants);
  const [scheduleKey, setScheduleKey] = useState('');

  const load = async () => {
    const [ps, key, surveys, pub] = await Promise.all([
      getDocs(collection(db, 'participants')),
      getDocs(collection(db, 'answerKey')),
      getDoc(doc(db, 'config', 'surveys')),
      getDoc(doc(db, 'config', 'public')),
    ]);
    setData({
      ps: ps.docs.map((d) => ({ ...(d.data() as Row), id: d.id })),
      key: Object.fromEntries(key.docs.map((d) => [d.id, d.data() as Key[string]])),
      surveys: surveys.data() as Surveys,
    });
    setConfig(pub.data() as PublicConfig);
  };
  useEffect(() => { load().catch(() => setError('데이터를 읽을 수 없습니다. 연구자 계정인지 확인하세요.')); }, []);

  if (error) return <main><Card><p className="error">{error}</p></Card></main>;
  if (!data || !config) return <main><Card><p>불러오는 중…</p></Card></main>;

  const scoped = data.ps.filter((p) => includeTest || !p.isTest);
  // 철회한 참가자의 응답은 분석 자료에서 제외한다.
  const usable = scoped.filter((p) => p.status !== 'withdrawn' && p.initial);
  const save = async (patch: Partial<PublicConfig>) => {
    await setDoc(doc(db, 'config', 'public'), patch, { merge: true });
    setConfig({ ...config, ...patch });
  };
  const messages = async () => {
    const snap = await getDocs(collectionGroup(db, 'messages'));
    const byId = new Map(usable.map((p) => [p.id, p]));
    const rows = snap.docs.flatMap((d) => {
      const p = byId.get(d.ref.parent.parent!.id);
      if (!p) return [];
      const m = d.data();
      return [{ participant: p.code, condition: conditionAtRound(p, m.trial), is_test: p.isTest, agent_mode: p.agentMode ?? 'scripted',
        round: m.trial + 1, claim_id: p.trials?.[`t${m.trial}`]?.claimId ?? '', seq: m.seq, sender: m.sender,
        input_mode: m.mode ?? '', text: m.text, at: m.at?.toDate().toISOString() ?? '',
        protocol_version: p.protocolVersion ?? '', opening_side: m.openingSide ?? '', moderator_target: m.generation?.moderatorTarget ?? '',
        initial_discussion_mode: p.initialDiscussionMode ?? '', round_discussion_mode: p.trials?.[`t${m.trial}`]?.discussionMode ?? '',
        model: m.generation?.model ?? '', prompt_version: m.generation?.promptVersion ?? '',
        strategy: m.generation?.strategy ?? '', choice_id: m.generation?.choiceId ?? '',
        temperature: m.generation?.temperature ?? '', generation_latency_ms: m.generation?.latencyMs ?? '',
        input_tokens: m.generation?.inputTokens ?? '', output_tokens: m.generation?.outputTokens ?? '',
        model_response_id: m.generation?.responseId ?? '',
        moderator_role: m.generation?.moderatorRole ?? '', peer_content_version: m.generation?.contentVersion ?? '',
        peer_side: m.generation?.peerSide ?? '', participant_chat_side: m.generation?.participantSide ?? '',
        dialogue_intent: m.generation?.dialogueIntent ?? '', opening_matches_initial: m.generation?.openingMatchesInitial ?? '',
        grounding_status: m.generation?.groundingStatus ?? '', basis_ids: JSON.stringify(m.generation?.basisIds ?? []),
        source_ids: JSON.stringify(m.generation?.sourceIds ?? []), review_passed: m.generation?.reviewPassed ?? '',
        review_model: m.generation?.reviewModel ?? '', review_attempts: m.generation?.reviewAttempts ?? '',
        review_version: m.generation?.reviewVersion ?? '', review_claim_position: m.generation?.reviewClaimPosition ?? '',
        dialogue_stage: m.generation?.dialogueStage ?? '', debate_policy_version: m.generation?.debatePolicyVersion ?? '',
      }];
    });
    rows.sort((a, b) => a.participant.localeCompare(b.participant) || a.round - b.round || a.seq - b.seq);
    download('messages', rows);
  };

  const url = location.origin;
  const capacity = recruitmentCapacity(config);
  const selectedCapacity = capacity > target ? recruitmentPlan.expandedParticipants : target;
  const prepareNumbers = async () => {
    setPreparing(true);
    setRecruitmentError('');
    try {
      const recruitment = await prepareRecruitment(db, selectedCapacity, scheduleKey);
      setScheduleKey('');
      setConfig((current) => current && { ...current, recruitment });
    } catch (error) {
      setRecruitmentError(error instanceof Error ? error.message : 'Participant numbers could not be prepared.');
    } finally {
      setPreparing(false);
    }
  };
  const participantLinks = () => download('participant_links', Array.from({ length: capacity }, (_, index) => {
    const number = index + 1;
    const link = new URL(url);
    link.searchParams.set('participant', String(number));
    return { participant_number: number, participant_link: link.toString() };
  }));
  return (
    <>
      <header><span>연구자 화면</span><span /><button type="button" className="link" onClick={() => void auth.signOut()}>로그아웃</button></header>
      <main>
        <Card wide>
          <h2>모집 상태: {config.studyOpen ? '🟢 열림' : '⚪ 닫힘'}</h2>
          <p>참가자 링크: <a href={url}>{url}</a></p>
          <p>테스트 링크 (타이머 단축, 데이터 분리):{' '}
            <a href="/?test=1" target="_blank">전체 연구 · 세 조건</a> · <a href="/?test=1&cond=neutral" target="_blank">neutral</a> · <a href="/?test=1&cond=pro_participant" target="_blank">pro_participant</a> · <a href="/?test=1&cond=pro_debater" target="_blank">pro_debater</a>
          </p>
          <p>토론 화면 바로 보기:{' '}
            <a href="/?test=1&demo=1&cond=neutral" target="_blank">neutral</a> · <a href="/?test=1&demo=1&cond=pro_participant" target="_blank">pro_participant</a> · <a href="/?test=1&demo=1&cond=pro_debater" target="_blank">pro_debater</a>
          </p>
          <p>{capacity ? `배정표에 등록된 참가자 번호: 1–${capacity}` : '실제 참가자 배정표를 준비해야 모집을 열 수 있습니다.'}</p>
          {!config.studyOpen && AGENT_MODE === 'live' && capacity < recruitmentPlan.expandedParticipants && (
            <div className="row">
              <label className="field">준비할 참가자 수
                <select value={selectedCapacity} disabled={preparing} onChange={(e) => setTarget(Number(e.target.value))}>
                  {capacity <= recruitmentPlan.defaultParticipants && <option value={recruitmentPlan.defaultParticipants}>{recruitmentPlan.defaultParticipants}</option>}
                  <option value={recruitmentPlan.expandedParticipants}>{recruitmentPlan.expandedParticipants}</option>
                </select>
              </label>
              {capacity === 0 && <label className="field">배정 키 (선택)
                <input autoComplete="off" disabled={preparing} value={scheduleKey} onChange={(e) => setScheduleKey(e.target.value)} />
              </label>}
              <Button secondary disabled={preparing || capacity >= selectedCapacity} onClick={prepareNumbers}>
                {preparing ? '배정표 준비 중…' : `참가자 번호 ${selectedCapacity}개 준비`}
              </Button>
            </div>
          )}
          {capacity > 0 && <Button secondary onClick={participantLinks}>참가자 링크 CSV 받기</Button>}
          {recruitmentError && <p className="error" role="alert">{recruitmentError}</p>}
          {!config.studyOpen && <p className="warn">모집을 열기 전에 확인: IRB 승인, 주장과 설문 검토, 아래 연구자 정보 입력.</p>}
          <Button secondary={config.studyOpen} disabled={!config.studyOpen && (!capacity || AGENT_MODE !== 'live')} onClick={async () => {
            if (config.studyOpen || confirm('실제 참가자 모집을 시작할까요? IRB 승인과 자료 검토가 끝났는지 확인하세요.')) await save({ studyOpen: !config.studyOpen });
          }}>{config.studyOpen ? '모집 닫기' : '모집 열기'}</Button>
        </Card>

        <Card wide>
          <h2>동의서·디브리핑에 표시할 정보</h2>
          {(['researcher', 'contact', 'irb'] as const).map((k) => (
            <label className="field" key={k}>{{ researcher: '연구자 / 소속', contact: '연락처', irb: 'IRB 승인번호' }[k]}
              <input value={config[k] ?? ''} onChange={(e) => { setSaved(false); setConfig({ ...config, [k]: e.target.value }); }} />
            </label>
          ))}
          <Button onClick={async () => { await save({ researcher: config.researcher ?? '', contact: config.contact ?? '', irb: config.irb ?? '' }); setSaved(true); }}>{saved ? '저장됨' : '저장'}</Button>
        </Card>

        <Card wide>
          <h2>진행 현황</h2>
          <label className="check"><input type="checkbox" checked={includeTest} onChange={(e) => setIncludeTest(e.target.checked)} /> 테스트 데이터 포함</label>
          <p>동의 {scoped.length}명 · 배정 {scoped.filter((p) => p.condition || p.conditionOrder).length}명 · 완료 {scoped.filter((p) => p.status === 'done' && !p.exitedEarly).length}명 · 중도 이탈 {scoped.filter((p) => p.exitedEarly).length}명 · 철회 {scoped.filter((p) => p.status === 'withdrawn').length}명</p>
          <table>
            <thead><tr><th>조건</th><th>배정</th><th>완료</th><th>사전 정답률</th><th>평균 확신도</th><th>참 주장 노출</th><th>거짓 주장 노출</th></tr></thead>
            <tbody>
              {balance(usable, data.key).map((b) => (
                <tr key={b.condition}><td>{b.condition}</td><td>{b.assigned}</td><td>{b.completed}</td><td>{b.accuracy}</td><td>{b.confidence}</td><td>{b.trueClaims}</td><td>{b.falseClaims}</td></tr>
              ))}
            </tbody>
          </table>
          <div className="row">
            <Button secondary onClick={() => load()}>새로고침</Button>
          </div>
        </Card>

        <Card wide>
          <h2>내보내기 (CSV)</h2>
          <p className="muted">위의 “테스트 데이터 포함” 설정을 따릅니다. 철회한 데이터는 제외됩니다.</p>
          <div className="row">
            <Button onClick={() => download('trials', trialRows(usable, data.key))}>라운드별</Button>
            <Button onClick={() => download('participants', participantRows(usable, data.surveys))}>참가자·최종 설문</Button>
            <Button onClick={() => download('initial_judgments', initialRows(usable, data.key))}>사전 판단 전체</Button>
            <Button onClick={messages}>대화 로그</Button>
          </div>
        </Card>
      </main>
    </>
  );
}
