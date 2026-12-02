# Controlled live agents

## Current live factual procedure

New sessions started in live mode use `factual-discussion-v3`. One mediator condition is assigned to each participant across three distinct factual claims. In-progress v2 sessions use their original timing and response order.

- **Mediator.** The model paraphrases each speaker’s main reason in up to 13 words using only the public claim and openings. If a phrase fails validation, the model retries that phrase. If the recap still fails validation, the moderator acknowledges both openings and gives the assigned preference line and common closing question. The transcript export identifies these turns with the `controlled-endorsement-summary-fallback` strategy. The summary prompt is identical across conditions. This adapts the three roles from [Song et al.](https://arxiv.org/html/2606.11693v1) to specific answers in a shared discussion. The opening screen asks participants to explain their recorded starting position and allows them to change their view during discussion. Any detected disagreement between the opening text and that position remains available in the export.
- **Factual material.** The [reviewed catalog](content/reviewed-claims.json) contains four true and four false items. Each entry records the exact statement, source, evidence, scope and the misconception that can explain the incorrect answer. Live sampling is limited to these items. The backend verifies exact claim wording before generating replies and supplies scientific evidence only for the supported answer. Other items remain available to legacy study versions.
- **Timing.** The clock starts when the discussion opens. The opening exchange runs to 2:00, the moderator phase to 3:00, and the follow-up to 6:00. The moderator responds at 2:00 when both opening messages are ready. Late or missing opening messages can shorten or prevent the intervention. The app logs the display time or undelivered status and closes the discussion at 6:00. Reloading uses the saved start. New test sessions use half the normal discussion time unless started with `timing=real`.
- **Turn cues.** Typed chat shows a typing indicator while a peer reply is pending. The app waits at least 900 ms before requesting the reply. The moderator shows a 1.5-second preparation cue before the scheduled intervention. If the opening exchange finishes too close to or after that time, the cue starts once the opening reply is ready and the moderator follows 1.5 seconds later, within the discussion deadline.
- **Peer replies.** The opening gives one reason within 24 words and 165 characters. Each follow-up addresses the latest objection using the reviewed claim brief. The peer can acknowledge a point, explain what it cannot verify, or cite a verified source. A separate reviewer checks relevance and stance. Follow-ups are capped at 30 words and 205 characters.
- **Response order.** For each claim, participants first give a private judgment, confidence rating, and optional reason. After the discussion they give a private judgment and confidence rating, then publicly choose True, False, or Withhold judgment. Once the participant submits, the app shows both public responses together. The simulated debater posts its assigned answer. The trial CSV records it as `debater_public_answer`. Participants can review the transcript on the judgment and public response screens. The round ends with ratings for pressure to agree, freedom to disagree, fairness, and ease of understanding. Form time estimates are guidance. Correct answers are shown during debriefing.

## Final questionnaires

New sessions use the [versioned questionnaire](content/literature-surveys.json). Both blocks ask about the three discussions together, after the final round. Each item’s numeric ID preserves its position in the source instrument.

- **Trust in the AI moderator.** Twelve role-adapted items from Jian, Bisantz, and Drury’s Trust in Automation Scale. The response scale runs from 1 (Not at all) to 7 (Extremely). The export averages all 12 responses after reversing items 01–05 as `8 - response`. [Jian et al. (2000)](https://doi.org/10.1207/S15327566IJCE0401_04), [AI-context validation and item list](https://pmc.ncbi.nlm.nih.gov/articles/PMC12098057/).
- **Quality of communication with the other debater.** Eleven items adapted from Liu et al.’s 15-item Quality of Communication Experience scale. The response scale runs from 1 (Strongly disagree) to 7 (Strongly agree). The selected items cover clarity (01–05), responsiveness (06, 08, 09), and comfort (11, 14, 15). The subset omits two items about silence, which is partly scheduled in this protocol, and two items about interpersonal trust. The export averages each dimension separately and reverses item 11. Treat these scores as exploratory for this adapted subset. [Liu et al. (2010), Table 1](https://research.wu.ac.at/files/37923086/comm2010_JAP_final_28_Jan_2010_with_author_infox.pdf#page=53).

The participant CSV preserves raw item ratings and labels the questionnaire version. Scale scores are blank when a required answer is missing. The 12/11-item setup follows the factual study protocol. Song et al. measured related constructs with a shorter three-item block for each. [Song et al. (2026), Appendix A.1](https://arxiv.org/html/2606.11693v1#A1.S1).

The reviewed answer text and links are included in the normal seed script. For an existing hosted study, `node scripts/seed.mjs --reviewed-answer-keys` checks the hosted wording and answer values before updating the eight debrief entries. This targeted command requires the existing researcher login. The frontend and backend are running locally for testing.

The v2 verification on 2 December 2026 covered 288 automated tests, the live frontend build, and the three live mediator conditions over the real API and Firebase. The final peer opening check completed all 16 combinations of claim and assigned answer with the real model after the opening instructions were revised. The first run completed 15 of 16. The quality filter rejected a sound-speed opening. These are synthetic checks. Participant perception and argument credibility are pilot outcomes.

## Historical validation

**Peer research.** The factual opening prompt, `protocol-agents-v8-reviewed-brief`, uses the assigned-side dialogue policy with the source-checked catalog above. The peer uses concise replies adapted from Salvi et al., with conversation memory and explicit control adapted from Flamino et al. Topic redirection and explicit agreement use short protocol messages logged with zero model tokens.

The peer and its reviewer default to `gpt-4.1-2025-04-14`. Server-side overrides are `OPENAI_PEER_MODEL` and `OPENAI_REVIEW_MODEL`. Moderator generation uses `OPENAI_MODEL` and defaults to `gpt-4.1-mini-2025-04-14`. Models, reviewer version, extracted position, retries, tokens and latency remain available in research exports.

## What each agent does

| Component | Live behavior | Control |
| --- | --- | --- |
| Simulated peer | Generates a short opening and responds to the latest point during follow-up | Starts opposite the saved private first answer. A separate model call checks replies for stance changes and relevance before display |
| Peer knowledge | Uses the eight source-reviewed briefs in new live sessions | Verified evidence supports the scientifically correct answer. The incorrect position can explain a tentative misconception |
| Evidence questions | Explains the basis of its previous statement or admits an assumption | No automatic progression to the next argument, invented studies, or fabricated citations |
| Reply review | Checks responsiveness, claim meaning, evidence, stance, and repetition | Rejects invalid replies and allows one revision. If both attempts fail, the UI shows a retry error; it never substitutes an old stock sentence |
| AI moderator | Paraphrases both opening messages and appends an assigned preference | One response scheduled at 2:00 in the current factual procedure |
| Audio / text | Browser speech synthesis in voice mode; full chat without audio in typed mode | The same interface rules apply in all mediator conditions |

**v3 replaces the sentence selector and fixed response templates.** Its wording is generated in context, usually in 1–3 sentences. The peer's instructions and reviewer both require a direct answer to the latest message. An evidence question such as “how do you know?” must receive an evidence/basis answer, not an unrelated spacesuit or appearance argument. There is no mandatory acknowledgment, generic praise, or fixed TRUE/FALSE prefix. The assigned side is maintained through instructions and review, not by prepending a position to arbitrary model text.

This is a methodological change from the earlier fully scripted response rules. The knowledge brief, model, temperature, length guidance, review process, and retry limit are the same across mediator conditions. Generated wording can vary with the conversation, and review is fallible. Do not combine versions as though they were the same stimulus. The Google Doc has not been changed.

The peer's generation and review inputs omit moderator messages, condition, private confidence, private reasons, participant code, and UID. Participant messages can still mention the moderator indirectly. A model also identifies the view expressed in the opening; a mismatch with the private first answer is logged and flagged in test mode without rewriting either side.

For the astronaut item, the old bone-growth, bone-loss, spacesuit-fit, and floating-video lines are not offered as usable arguments. The reviewed height observation is supported by [NASA's spinal ultrasound investigation](https://www.nasa.gov/image-article/astronauts-perform-spinal-ultrasound-investigation/). The skeptical side is not given fake scientific counterevidence: it may question the participant's proposed cause, ask about measurements, or acknowledge that its doubt is an inference. It must not redefine temporary height change as permanent bone growth. A mistaken belief can be represented without pretending it has valid scientific proof.

Briefs and the generation/review prompts are in `server/peer-knowledge.mjs` and `server/peer-dialogue.mjs`. Unreviewed claim material still needs source checking before recruitment. A successful model review is not proof of factual accuracy, naturalness, or participant credibility; it is a runtime check to be assessed in the pilot.

## Historical published moderator prompts

The source is Tianqi Song, Chi-Lan Yang, Zihan Liu, Zhengtao Xu, Yibin Feng, and Yi-Chieh Lee (2026), [*Understanding and Supporting Online Discussion with Opinionated Chatbots*](https://arxiv.org/html/2606.11693v1), Appendix A.2.2, DOI 10.1145/3817024, licensed CC BY 4.0. The published prompt wording, including typos, is stored in `server/moderator-prompts.mjs`. Whitespace is normalized; only the economic-growth/environment topic is replaced with the current factual claim at runtime. No extra system instructions or fixed closing are appended.

The mapping is neutral → balanced, participant-supporting → reinforcing, and peer-supporting → opposing. The published prompts address the real participant's input, so the model receives the participant's opening text rather than a mixture of both discussants' views. The response is extracted from a structured JSON `text` field and displayed as generated. It must end with a question, as the published prompts request.

The published-prompt setup is retained for historical comparisons. The three published prompts also differ in tone and argument count: balanced supplies support and counterargument, whereas reinforcing and opposing supply one argument. Consequently this is no longer a manipulation of only the final endorsement sentence. The source paper used policy discussion and repeated preparatory chatbot interactions before a separate human discussion; our factual, three-party, single-intervention setup remains an adaptation.

The source used `gpt-3.5-turbo`; the application retains the pinned `gpt-4.1-mini-2025-04-14` snapshot, temperature 0.2, and maximum 1,000 output tokens. The current [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create) and [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs) are API adaptations. `store: false` disables Responses storage, not all possible provider retention. The source prompts contain no fact-grounding or injection hardening; preserving them verbatim does not guarantee factual accuracy or stance fidelity. Inspect live pilot transcripts, especially when a condition must defend an incorrect factual claim.

## Run locally

Participants can choose **Type messages** or **Use microphone** on the consent page and change **Discussion format** throughout the active study. The selection is saved in the participant record and restored on reload. Typed mode skips sound/microphone checks, never starts speech recognition or plays bot speech, and shows the full chat history with Enter-to-send and Shift+Enter for a new line. All three rounds use the selected format; questionnaires retain their standard on-screen response controls. Voice mode retains the sound/microphone checks.

The dataset records the initial format, current format, per-round format, timestamped format switches, and each participant message's input mode. Because switching format can affect communication patterns, inspect these fields during analysis. Format choice does not change the mediator condition or its prompt.

Requires Node 22.12+ or Node 24 and the locked npm dependencies.

1. Copy `.env.example` to `.env.local` if a local file does not already exist. Put the existing key in `OPENAI_API_KEY`. Never use a `VITE_` prefix for a secret. `.env.local` is ignored by Git.
2. Run `npm ci`, then `npm run dev`.
3. Open `http://127.0.0.1:5173/?test=1&cond=neutral`. The banner should say **live controlled agents**. Complete the first judgments and choose typed or voice setup to enter the discussion.
4. Use **Restart test** if the browser has an older scripted session. Sessions retain their original `agentMode` on reload. Try the other two conditions in new test sessions.
5. The participant speaks first. The peer replies in context, the moderator paraphrases both openings and states its assigned stance, and the peer responds to further points from the reviewed claim brief. If the API fails, the UI shows an error and a retry button.

`npm run dev` starts the browser app and a server at `127.0.0.1:8787`. The Vite proxy forwards `/api/agents` to that server. Development mode watches the server's source files and restarts the API when they change. `npm run dev:scripted` starts the original prerecorded study; use it without `VITE_AGENT_MODE=live` in local configuration. `npm run api` starts only the server. Restart after updating the env file.

Local tests use the existing Firebase project and create records flagged `isTest`; they are not a separate database. Automated unit tests use mocks and do not write to Firebase or call OpenAI. Do not run seed, wipe, or deploy commands as part of an agent smoke test.

## Real participant enrollment

Use the real-study URL without `test=1`. After consent, participants enter the study number provided by the research team and their age. AI tool use and comfort discussing a topic in English are optional. The researcher dashboard can export individualized participant links that prefill the number.

The [recruitment plan](content/recruitment-plan.json) defaults to 18 numbers. Each number reserves one order of the three moderator stances and one order of the three factual claims. An 18-person block combines all six stance orders with three claim-to-stance rotations. Within each completed block, each claim is discussed twice under each stance in each position, and both claim and stance transitions are balanced. Reserve claims stay in the assigned stance and position and are flagged in the trial CSV.

The trial CSV includes the stance, manipulation check, and trust and communication scores from that discussion. The messages CSV includes the actual stance per discussion. Use `/?test=1` with live agents to preview all three stances. The existing dedicated links still preview one selected stance.

Configure the live frontend and backend and publish the recruitment Firestore rules. In the researcher dashboard, choose 18 or 50 participant numbers and download the link CSV. Preparation leaves recruitment closed. To use a prepared assignment workbook, paste its schedule key into the dashboard before preparing the first participant numbers. The key is stored in the researcher-only configuration so later expansion follows the same schedule. The command-line option reads the key from `STUDY_RECRUITMENT_KEY`. The 50-person schedule has two complete blocks and 14 assignments from a third. Stance and claim counts within each position, and stance-to-claim pairings overall, differ by at most one across the 50 assignments. Immediate carryover is exactly balanced only in complete blocks. To prepare a schedule from the command line:

```sh
npm run seed -- --account-only
npx firebase-tools deploy --only firestore:rules
npm run seed -- --prepare-recruitment --participants=18
```

The preparation command requires the existing researcher login. Use `--participants=50` for the larger schedule. The command also supports complete blocks of 18 and keeps previously issued assignments when capacity increases.

## Hosting and data

The existing Firebase Hosting deployment is static. It cannot keep an OpenAI key secret or run this Node server. Nothing here enables Firebase billing or deploys a backend.

For an online pilot, host `server/index.mjs` on an HTTPS-capable Node service and configure its server-side secret. Set `AGENT_HOST=0.0.0.0` and `AGENT_PORT` to the service's assigned port. Set `AGENT_ALLOWED_ORIGINS` to the exact frontend origin(s). A production live build needs `VITE_AGENT_MODE=live` and `VITE_AGENT_API_BASE=https://<backend-origin>` (or a configured same-origin `/api` reverse proxy). A plain `npm run build` retains the original scripted mode unless live mode is explicitly configured. The existing deployment command does not deploy the agent server.

Non-test generation is disabled by default. It requires both `ALLOW_LIVE_STUDY=true` on the server and an open study in Firestore. Test links can still create test sessions; protect a public pilot backend against abuse and set an appropriate provider spending limit before exposing it. The service coalesces concurrent requests for one turn within a server process, caps active generations, and caps turns per round. These are not a global monetary budget or a distributed rate limiter.

The endpoint verifies a Firebase ID token using Firebase Admin. It derives participant identity, assigned condition, current claim, initial stance, and transcript from the database; the request body accepts only `trial` and `seq`. Firestore REST requests use that participant's token, so [existing security rules still apply](https://firebase.google.com/docs/firestore/use-rest-api). No Firebase service-account key is needed for these participant-scoped reads/writes. The current client-writable research records are not a tamper-proof audit system.

Only the claim and discussion text required for the task go to OpenAI. Private confidence, private reasons, participant code, and Firebase UID are not included in the model input. The peer receives its fixed stance, which is derived from the participant's initial stance. Review the added OpenAI-processing disclosure in the live consent screen with the study team before recruitment.

Messages and CSV exports include agent mode, prompt version, strategy, knowledge/basis/source IDs, review outcome and attempts, actual model, temperature, response ID, generation latency, and token usage. Old sessions export as `scripted`. Results from different modes should be identified explicitly during analysis.

## Validation

`npm test` checks all three published moderator roles, both initial sides, peer input isolation, contextual reply review, source limits, the reported astronaut and lightning conversations, opening mismatches, duplicate/concurrent requests, withdrawal, inactive rounds, authentication, origin restrictions, upstream failure/refusal/incomplete responses, and Firestore serialization. `npm run build` checks content balance, TypeScript, and the production bundle.

The UI tests also complete the entire typed study with mocked storage and agents: all three rounds, private/public responses, final questionnaires, debrief, and a reload. They assert that no microphone setup, speech playback, or audio preloading occurs, and cover unsupported speech browsers and failed format saves. These UI tests do not call OpenAI or write to Firebase.

With the local server running, `npm run smoke:agents` performs a real authenticated Firebase/OpenAI check for neutral; append `-- --all-conditions` to check all three conditions. This is an explicit paid API test, not part of `npm test`: it normally makes five model calls per condition, or up to nine with revisions and creates synthetic sessions flagged `isTest`. It verifies the opening, assigned published moderator role, reviewed contextual peer reply, five stored messages, and a cached retry. Moderator text from these synthetic sessions is printed for human fidelity review. Cleanup withdraws each synthetic session, removes its messages and responses, and deletes its temporary anonymous login. Minimal withdrawn test records remain under the existing Firestore rules.

For the earlier v2 peer on **1 December 2026**, all three published-prompt conditions passed the live transport/storage check using `gpt-4.1-mini-2025-04-14`: five messages were stored per synthetic session and retries reused the saved response. The reported lightning conversation was also replayed with the real model, using a TRUE private baseline and FALSE peer: the peer maintained FALSE and answered the agreement check directly. A separate check identified the original FALSE-baseline / TRUE-opening mismatch without changing either recorded side. Older conversations retain their original prompt versions.

**Fidelity observations from the published moderator prompts:** the balanced bats response opened with “You're right”, and the opposing response shifted the proposition from “can see” to “can see well.” Thus the transport checks passed but strict stance fidelity was not established. The exact source prompts have been retained as requested. These observations should motivate a factual-task pilot or an explicitly approved adaptation before data collection; do not report the three conditions as validated solely because API requests succeeded. A voice/credibility pilot remains necessary as well.

## Current live peer evaluation

`npm run check:peer` runs paid API evaluations with synthetic astronaut and lightning conversations, without creating Firebase participant records. Append `-- --save` to save the output to `validation/peer-dialogue-v3.json`. It checks model-reviewed replies, retained assigned-side metadata, length limits, and exact repetition; read the saved transcript to assess quality yourself. The test is not part of `npm test`.

Each peer turn normally uses one generation and one separate review request. One revision is allowed, with a 40-second overall model budget. Successful messages log total tokens and latency across all attempts, the accepted generation response ID, reviewer model, review attempts, knowledge status, and the fact/reasoning/source IDs used. Cached retries do not regenerate a saved message. Rejected drafts are not displayed or stored as participant-visible messages.
