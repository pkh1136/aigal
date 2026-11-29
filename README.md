# AI갤 보관함

매일 아침 받는 패러디 게시글을 모아 보는 정적 웹페이지입니다. 글은 암호화되어 있어 비밀번호가 있어야 보입니다.

## 새 글 추가

```
node scripts/add-post.mjs --html mail.html --title-file title.txt
git add data && git commit -m "새 글" && git push
```

글을 추가할 때는 비밀번호가 필요 없습니다(`data/key.json`의 공개키로 잠급니다).
`data/key.json`을 새로 만들면 기존 글은 열 수 없게 되므로 덮어쓰지 마세요.

- 평문 메일, 제목, 비밀번호는 커밋하지 않습니다.
- 파일 이름에는 글을 보낸 날짜·시각이 드러납니다.
