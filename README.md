# Astral Jump 한국어판 (한글화)

> 원작: [David7ce/astral-jump](https://github.com/David7ce/astral-jump) (MIT 라이선스) · 영문 원본 README는 [README.en.md](README.en.md)
>
> **▶ 플레이: https://sigco3111.github.io/astral-jump/**
>
> **비공식 번역 (Unofficial translation, based on 0.6.4)** · 공식 게임: **[david7ce.itch.io/astral-jump](https://david7ce.itch.io/astral-jump)**. 원작자의 허락을 받아 공개하며, 원작 1.1.0 이상은 이 포크에 합치지 않습니다.

**Astral Jump**는 [Game Off 2026](https://itch.io/jam/game-off-2026) (주제 **SHIFT**)에 출품된 픽셀아트 플랫포머입니다. 자정에 멈춘 탑을 오르는 몽유자가 되어, **SHIFT**를 누르는 동안 몸을 벗어난 유체 상태로 벽을 통과하세요. 시간은 느려지지만 막대가 닳습니다.

| 플레이어 선택 | 장 소개 | 방 1-1 |
| --- | --- | --- |
| ![플레이어 선택](docs/ko/ko-players.png) | ![장 소개](docs/ko/ko-story.png) | ![방 1-1](docs/ko/ko-room-1-1.png) |

## 한글화 내용

- **한국어(ko)를 세 번째 언어로 추가**하고 기본 언어로 설정했습니다. 타이틀의 `L` 키나 일시정지 메뉴에서 한국어 → English → Español 순으로 바꿀 수 있습니다.
- 메뉴, HUD, 안내 메시지, 플레이어 화면, 세계 지도, 기록, 크레딧, 장 소개·결말 이야기, 동료 NPC 대사, 캐릭터 소개를 번역했습니다.
- 캐릭터·동료 이름(Iris, Nao, Vero, Lumen, Oria, Sella, Nadir)은 원문 그대로 두고, 'El Archivista'만 '기록관'으로 표시합니다.
- 한글 픽셀 글꼴 [Galmuri11](https://github.com/quiple/galmuri) (SIL OFL 1.1)을 내장했습니다. 라이선스 파일은 `public/fonts/Galmuri-OFL.md`입니다.
- 번역은 영어 원문을 기준으로 했으며, `src/content/ko.ts`에 있습니다. 스페인어·영어 데이터는 그대로입니다.
- `tests/ko.test.ts`가 모든 영어 문장에 한국어 번역이 있는지, UI 문구의 `{변수}` 자리표시자가 맞는지 검사합니다.

## 조작법

- `←` `→` 또는 `A` `D`: 이동 · `Space`, `↑`, `W`: 점프 (길게 누르면 높이, 짧게 누르면 작은 점프)
- `Shift`: 유체 투사 (누르고 있는 동안 유지). 유체 상태에서는 점프를 길게 누르면 날고, 두 번 두드리면 유체 점프
- `Esc`: 일시정지·설정 · `R`: 방 다시 시작 · `M`: 음소거
- 타이틀: `C` 이어하기, `L` 언어, `V` 세계 지도, `B` 기록, `T` 다락방(해금 후), `P` 플레이어
- 게임패드와 모바일 터치 패드를 지원합니다.

## 두 개의 세계

| | 육체 | 유체 |
| --- | --- | --- |
| 바닥, 발판 | 단단함 | 단단함 |
| 벽 | 단단함 | **통과** |
| 유체 슬랩 | 희미한 윤곽만 보임 | 단단함 |
| 장막 | **통과** | 단단함 |
| 가시 | 피해 | 피해 |
| 그림자 | 닿으면 피해 | 지나가도 안전 |
| 도깨비불 | 안전 | **닿으면 피해** |

## 개발

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # 번역 검사 포함 테스트
npm run build    # tsc + vite build, dist/ 생성
```

기술 스택: Phaser 3, TypeScript, Vite. 그래픽과 사운드는 모두 코드로 생성되며 별도 에셋 파일이 없습니다.

## 배포

`gh-pages` 브랜치에 빌드 결과(`dist/`)를 올려 GitHub Pages로 배포합니다. 빌드는 상대 경로(`base: './'`)라 하위 경로에서도 동작합니다.

## 라이선스와 출처

원작 코드는 David7ce의 MIT 라이선스(`LICENSE`)를 따르며, 이 저장소는 한국어 번역을 더한 비공식 한글판입니다. 원작과 기술 문서는 [원본 저장소](https://github.com/David7ce/astral-jump)를 참고하세요.
