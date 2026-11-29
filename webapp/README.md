# AI 중재자 실험 웹앱

- 참가자 링크: https://ai-moderator-study-ed7da2.web.app
- 연구자 화면: https://ai-moderator-study-ed7da2.web.app/admin (비밀번호는 `ADMIN_LOGIN.txt`, git에는 올리지 않음)
- Firebase 프로젝트: `ai-moderator-study-ed7da2` (무료 Spark 요금제, 결제 계정 없음)

## 테스트하기

모집이 닫혀 있어도 테스트 링크는 동작합니다. 데이터에는 `is_test`가 붙어 본 자료와 분리됩니다.

| 조건 | 주소 |
|---|---|
| 중립 | `/?test=1&cond=neutral` |
| 참가자 편 | `/?test=1&cond=pro_participant` |
| 토론자 편 | `/?test=1&cond=pro_debater` |

테스트에서는 타이머가 짧습니다. 실제 시간으로 보려면 `&timing=real`을 붙입니다. 화면 위의 `Restart test`로 처음부터 다시 합니다.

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
| 후속 토론 | 4분 이후 + 답장 1회 이상이면 종료 가능, 5분에 입력 마감 |
| 토론자 발화 | 사전 작성 3개, 이후 공통 문구 |
| 중재자 요약 | 사전 작성 요약 (참가자의 실제 발언은 반영하지 않음) |
| 토론자의 공개 응답 | 보여주지 않음 |
| 최종 설문 | 3라운드 뒤 1회 |

## 알아둘 한계

- 서버 코드가 없습니다(무료 요금제). 조건·정답은 Firestore 규칙으로 막지만, 타이머와 응답 순서는 브라우저가 관리하므로 개발자 도구를 다루는 참가자는 우회할 수 있습니다. 주장별 양측 논거는 동의한 참가자가 기술적으로 읽을 수 있습니다.
- 재참여 방지는 같은 브라우저에 한합니다. 필요하면 모집 단계에서 관리하세요.
- 토론자는 질문에 직접 답하지 못합니다. 파일럿에서 참가자가 눈치채는지 확인하세요(마지막 자유 응답 문항).
- 무료 한도(하루 읽기 5만·쓰기 2만 수준)를 넘으면 과금 없이 일시적으로 거절됩니다. 50명 규모에는 여유가 있습니다. 데이터는 서울 리전에 저장됩니다.
