# 로또 추첨기 (가족용 모바일 웹앱)

스마트폰 브라우저에서 열고 홈 화면에 추가해 쓰는 앱이에요. 내 번호와 기록은 각자의 폰에만 저장돼요.

## 무료로 인터넷에 올리기

처음 한 번만 하면 되고, 그 뒤에는 당첨번호가 매주 자동으로 갱신돼요.

### 1. GitHub 가입
<https://github.com/signup> 에서 가입하세요. 아이디가 앱 주소에 들어가니, 실명이 드러나지 않는 아이디를 추천해요.

**저장소를 만들기 전에** <https://github.com/settings/emails> 에서 **Keep my email addresses private**를 켜세요. 켜지 않으면 내 이메일 주소가 공개 기록에 남아요.

### 2. 저장소 만들기
1. <https://github.com/new> 를 여세요.
2. **Repository name**에 `lotto`를 적으세요.
3. **Public**을 고르세요. (무료 계정에서는 Public이어야 앱 주소가 생겨요.)
4. **Add README**를 켜고 **Create repository**를 누르세요.

### 3. 웹 주소 켜기 (파일보다 먼저)
1. 저장소 위쪽의 **Settings**를 누르고, 왼쪽에서 **Pages**를 누르세요.
2. **Build and deployment**의 **Source**를 **GitHub Actions**로 바꾸세요.

### 4. 파일 올리기
1. 받은 `lotto-web.zip`의 압축을 푸세요.
2. 저장소 첫 화면에서 **Add file → Upload files**를 누르세요.
3. 압축을 푼 폴더 **안에 있는 것 전부**(`.github`, `site`, `scripts`, `tests`, `package.json`, `README.md`)를 브라우저 창으로 끌어다 놓으세요.
4. 목록이 다 올라오면 아래의 **Commit changes**를 누르세요.
5. 저장소 첫 화면에 `.github` 폴더가 보이는지 확인하세요. 안 보이면 이렇게 만들면 돼요.
   - **Add file → Create new file**을 누르고 이름 칸에 `.github/workflows/deploy.yml`을 적으세요.
   - 압축을 푼 폴더의 `.github/workflows/deploy.yml`을 메모장으로 열어 내용을 전부 붙여 넣고 **Commit changes**를 누르세요.

### 5. 확인하기
1. 저장소 위쪽의 **Actions**에서 실행이 초록색 체크로 끝나면 성공이에요.
2. 주소는 `https://내아이디.github.io/lotto/` 예요.
3. 빨간색 ✕가 나오면 3번 설정을 확인한 뒤, 그 실행을 눌러 **Re-run all jobs**를 누르세요.

## 가족에게 보내기

주소를 카카오톡으로 보내고, 아래처럼 하라고 알려 주세요.

- **안드로이드(크롬):** 주소를 열고 메뉴(⋮) → **홈 화면에 추가** 또는 **앱 설치**
- **아이폰(사파리):** 주소를 열고 공유 버튼 → **홈 화면에 추가**
- 카카오톡 안에서 바로 열었다면 먼저 크롬이나 사파리로 다시 열어 주세요.
- **내 번호는 홈 화면에 추가한 앱을 열어서 등록하세요.** 아이폰은 사파리와 홈 화면 앱의 저장 공간이 서로 달라요.

앱을 지우거나 브라우저의 사이트 데이터를 지우면 내 번호와 기록도 사라져요.

## 당첨번호 자동 갱신

- 매주 토요일 밤 9시 10분에 동행복권에서 새 회차를 받아 `site/lotto_data.json`에 더해요.
- GitHub의 예약 실행은 늦어지거나 빠질 수 있어서 9시 40분, 10시 25분, 일요일 오전 10시 10분에 다시 확인해요. 이미 받았으면 아무것도 하지 않아요.
- 동행복권에 접속되지 않으면 예비 출처(<https://smok95.github.io/lotto/>)에서 받아요.
- 일요일까지 새 회차를 못 받으면 실행이 실패로 끝나고, GitHub가 메일로 알려 줘요.
- 바로 갱신하려면 **Actions → 당첨번호 갱신과 배포 → Run workflow**를 누르세요.
- GitHub는 공개 저장소에 60일 동안 활동이 없으면 예약 실행을 꺼요. 갱신이 멈췄다면 **Actions**에서 이 작업을 열고 **Enable workflow**를 누르세요.

## 폴더 구조

```
site/                 가족 폰에 보이는 앱
  index.html            화면
  lotto_data.json       1회부터 최신 회차까지의 당첨번호
  manifest.json, sw.js  홈 화면 앱, 오프라인 실행
  js/, css/, icons/     로직, 디자인, 아이콘
scripts/update-data.mjs 새 회차 받기
.github/workflows/      매주 자동 실행과 배포
tests/                  로직 검사 (npm test)
```
