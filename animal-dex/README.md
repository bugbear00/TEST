# 우리 가족 동물 도감

가족이 동물 사진을 올리면 Notion에 쌓이고, Claude가 하루 한 번 모아서 종을 식별해 번호를 붙입니다. Claude API를 쓰지 않으므로 API 요금이 없습니다.

```
휴대폰 → Vercel 앱 → Notion(식별 대기) → Claude 예약 작업 → Notion(No. 발급) → 도감 화면
```

## 설치

### 1. Notion 연동 키

1. <https://www.notion.so/profile/integrations>에서 내부 연동(Internal integration)을 새로 만듭니다. 권한은 콘텐츠 읽기, 업데이트, 입력이 필요합니다.
2. 연동의 비밀 키를 복사해 둡니다.
3. Notion에서 **우리 가족 동물 도감** 페이지를 열고 `···` → **연결**에서 만든 연동을 추가합니다. 이 페이지에만 연결하세요.

### 2. Vercel

1. **Add New → Project**에서 이 저장소를 고릅니다.
2. **Root Directory**를 `animal-dex`로 바꿉니다. Framework는 **Other**입니다.
3. 환경변수 4개를 넣고 배포합니다.

| 이름 | 값 |
|---|---|
| `NOTION_TOKEN` | 1에서 복사한 키 |
| `NOTION_SPECIES_DS` | 동물 도감 데이터 소스 ID |
| `NOTION_SIGHTINGS_DS` | 발견 기록 데이터 소스 ID |
| `FAMILY_PASSWORD` | 가족 비밀번호. 추측하기 어렵게 12자 이상 |

> 이 저장소는 공개입니다. 키와 비밀번호를 코드나 커밋에 넣지 마세요.

비밀번호를 바꾸고 다시 배포하면 모든 기기에서 로그아웃됩니다.

### 3. 일괄 식별

`batch-prompt.md`의 `<NOTION_…>` 두 곳을 채운 내용으로 Claude 예약 작업을 만들고 Notion 커넥터를 연결합니다. 구독 사용량을 쓰므로, 요금이 붙지 않게 하려면 Claude 설정에서 추가 사용량(한도 초과분 유료 사용)을 꺼 두세요.

## 상태

| 상태 | 뜻 |
|---|---|
| 식별 대기 | 다음 일괄 식별을 기다림 |
| 확인 필요 | 종을 확정하지 못해 가족이 골라야 함 |
| 사용자 선택 | 가족이 고른 이름으로 다음 일괄 때 등록 |
| 완료 / 식별 불가 | 처리 끝 |

## 개발

```
npm test      # 가짜 Notion으로 API 테스트
npm run dev   # http://localhost:3000, 비밀번호 test, 가짜 데이터
```

`public/exifr.js`는 [exifr](https://github.com/MikeKovarik/exifr) 7.1.3 lite 빌드(MIT)입니다.
