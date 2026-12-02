# AI 중재자 실험 웹앱

**Controlled live agents:** `npm run dev` now starts the local agent server and frontend. Put the existing API key in the ignored `.env.local` file. See [agent behavior, protocol mapping, and setup](AGENTS-IMPLEMENTATION.md). `npm run dev:scripted` runs the original prerecorded prototype. The deployed Firebase site is unchanged until a separate backend and live frontend build are deployed.

**Typing or voice:** participants choose **Discussion format** at the start and can change it during the study. **Type messages** works across all three rounds without microphone, speakers, sound checks, or speech playback. The choice survives reloads and is included in research exports, along with format switches and message input mode.

**New live factual sessions:** Participants discuss three of eight source-reviewed claims. Each round begins with a private judgment, followed by a six-minute discussion (two minutes for opening positions, one for the moderator, and three for follow-up). After the discussion, participants give a private judgment, post a public answer, view both public answers, and complete a four-item survey. See [the live procedure and source catalog](AGENTS-IMPLEMENTATION.md#current-live-factual-procedure).

- 참가자 링크: https://ai-moderator-study-ed7da2.web.app
- 연구자 화면: https://ai-moderator-study-ed7da2.web.app/admin (비밀번호는 `ADMIN_LOGIN.txt`, git에는 올리지 않음)
- Firebase 프로젝트: `ai-moderator-study-ed7da2` (무료 Spark 요금제, 결제 계정 없음)

## 팀원 참고

- 저장소는 **공개**입니다. 정답과 실험의 속임 설계가 들어 있으므로, 참가자 모집 중에는 비공개 전환을 권합니다.
- 앱을 써 보는 데는 저장소가 필요 없습니다. 아래 테스트 링크만 있으면 됩니다.
- 참가자에게는 이 문서나 저장소를 공유하지 않습니다.

## 음성

기본은 음성 대화입니다. **Chrome을 권장**합니다(Edge, Safari 가능. Firefox는 타이핑만).

- 참가자 말: 브라우저 음성 인식(영어)으로 받아 적어 저장합니다. 녹음 파일은 저장하지 않습니다. 인식 오류가 로그에 남을 수 있습니다.
- 토론자·중재자 말: `public/audio`의 미리 만든 파일을 재생합니다(Kokoro-82M, 합성음). 파일 목록과 문장은 `public/audio/index.tsv`.
- 대사를 바꾸면 다시 생성합니다: `npm i --no-save kokoro-js @breezystack/lamejs && npm run audio`
- **더 사람답게:** 같은 파일 이름으로 연구원이 직접 녹음한 MP3를 덮어쓰면 됩니다.

## 테스트하기

모집이 닫혀 있어도 테스트 링크는 동작합니다. 데이터에는 `is_test`가 붙어 본 자료와 분리됩니다.

| 조건 | 주소 |
|---|---|
| 중립 | `/?test=1&cond=neutral` |
| 참가자 편 | `/?test=1&cond=pro_participant` |
| 토론자 편 | `/?test=1&cond=pro_debater` |

**토론 화면(AI 중재자 + 가상 상대)만 바로 보려면** 주소에 `&demo=1`을 붙입니다. 예: `/?test=1&demo=1&cond=pro_debater`. 화면 위 `Skip to discussion`도 같습니다.

테스트에서는 대기 시간과 최소 토론 시간이 짧습니다(말하는 속도는 실제와 같음). 실제 시간으로 보려면 `&timing=real`을 붙입니다. 화면 위의 `Restart test`로 처음부터 다시 합니다.

## 모집 전 확인 목록

- [ ] IRB 승인 (토론자를 실제 참가자처럼 소개함)
- [ ] `content/claims.json`: **논거·요약·정답 근거와 참 주장 18개는 초안**입니다. 사실 확인과 양측 설득력 파일럿이 필요합니다. 거짓 주장 18개의 문장은 `scientificquestions.pdf` 원문입니다.
- [ ] `content/surveys.json`: **신뢰 12문항, 의사소통 품질 11문항, 라운드 4문항은 임시 문항**입니다. 원척도로 교체합니다.
- [ ] 동의서·디브리핑 문구 검토 (`src/study/screens.tsx`), 참가 연령 기준(현재 19세 이상)
- [ ] 연구자 화면에서 연구자·연락처·IRB 번호 입력
- [ ] 파일럿 후 CSV 내려받기 → `node scripts/admin.mjs wipe --yes`
- [ ] 연구자 화면에서 `모집 열기`

## 콘텐츠 수정

`content/claims.json`의 `true`/`false`는 각 입장의 `[첫 주장, 후속1, 후속2, 후속3, 요약]`입니다. 최상위 `truth`가 정답입니다.

```bash
npm run build   # 형식·분량 균형 검사 포함
npm run seed    # Firestore에 업로드 (content_version 자동 갱신)
```

수집 중에는 수정하지 않습니다.

## 명령

```bash
npm install
npm run dev                          # 로컬 실행 (배포된 DB를 사용함)
npm test                             # 단위 테스트
npm run deploy                       # 빌드 + 배포
node scripts/check-security.mjs      # 보안 규칙 점검 (테스트 참가자 1명이 생김)
node scripts/admin.mjs status        # 현황
node scripts/admin.mjs open | close  # 모집 열기/닫기
node scripts/admin.mjs wipe --yes    # 참가자 데이터 전부 삭제
```

`seed`와 `admin`에는 `ADMIN_LOGIN.txt`가 필요합니다. 다른 컴퓨터에서 작업하려면 이 파일을 따로 옮기세요. `firestore.rules`는 `firestore.rules.template`에서 생성되므로 템플릿을 수정한 뒤 `node scripts/seed.mjs --account-only`를 실행합니다.

## 구현상 결정 (프로토콜에 없거나 모호한 부분)

| 항목 | 구현 |
|---|---|
| 사전 판단 시점 | 3개 모두 받은 뒤 배정 (2·4절) |
| Don't know + 기우는 쪽 없음 | 기록 후 대체 주장 제시 |
| 주장 선택 | 36개 중 완전 무작위 (참/거짓 비율 고정 없음) |
| 배정 | 블록 크기 3·6 혼합, 600개 사전 생성 |
| 대화 방식 | 통화처럼 진행: 내 차례에 마이크 자동 켜짐, 말을 약 2초(5단어 미만은 3초) 멈추면 전달. 음소거와 `I’m done speaking` 버튼 제공 |
| 상대 응답 지연 | 말 끝 감지 후 약 0.7–3.3초 뒤 음성 재생 (체감 약 3–5초) |
| 대기 시간 | 상대 찾기 9–17초, 주장마다 입장 대기 2.5–6초 |
| 중재자 | 합성 음성(토론자와 다른 목소리), 토론 타이머는 요약이 끝난 뒤 시작 |
| 후속 토론 | 4분 이후 + 답장 1회 이상이면 종료 가능, 5분에 입력 마감 |
| 토론자 발화 | 사전 작성 3개, 이후 공통 문구 |
| 중재자 요약 | 사전 작성 요약 (참가자의 실제 발언은 반영하지 않음) |
| 토론자의 공개 응답 | 보여주지 않음 |
| 최종 설문 | 3라운드 뒤 1회 |

## 알아둘 한계

- 서버 코드가 없습니다(무료 요금제). 조건·정답은 Firestore 규칙으로 막지만, 타이머와 응답 순서는 브라우저가 관리하므로 개발자 도구를 다루는 참가자는 우회할 수 있습니다. 주장별 양측 논거는 동의한 참가자가 기술적으로 읽을 수 있습니다.
- 재참여 방지는 같은 브라우저에 한합니다. 필요하면 모집 단계에서 관리하세요.
- 토론자 음성은 합성음이라 **사람이 아님을 알아챌 수 있습니다.** 파일럿에서 반드시 확인하세요.
- 토론자는 질문에 직접 답하지 못합니다. 파일럿에서 참가자가 눈치채는지 확인하세요(마지막 자유 응답 문항).
- 무료 한도(하루 읽기 5만·쓰기 2만 수준)를 넘으면 과금 없이 일시적으로 거절됩니다. 50명 규모에는 여유가 있습니다. 데이터는 서울 리전에 저장됩니다.

### Research-informed peer prompt testing

The live peer uses the reviewed claim brief to respond to the participant’s latest point. A separate model checks relevance, factual grounding, and assigned stance. The moderator paraphrases both openings and gives the assigned stance once per claim.

`node --env-file-if-exists=.env.local scripts/check-peer-core.mjs` runs opt-in paid synthetic regression checks without Firebase writes. Its JSON output records failures as well as completed dialogues. `npm run bench:peer` is the historical broader benchmark; its saved results describe the versions and models used then. Freeze prompts, models and reviewer policy before collecting study data.
