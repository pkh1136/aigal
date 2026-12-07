// 업적 배지 설정. 문구와 조건만 여기서 고치면 된다.
// test에 들어오는 값은 저장된 횟수뿐이다 (글 내용은 들어오지 않는다).
// secret: true인 배지는 얻기 전까지 이름과 설명을 가린다.
//   unlocks 잠금 해제 횟수 · readCount 읽은 글 수 · nightReads 새벽 3시대에 읽은 횟수
//   oldReads 1년 넘은 글을 읽은 횟수 · visitStreak 연속 방문 일수 · konami 숨은 커맨드 · randoms 랜덤 열기 횟수
export default [
  { id: 'first-unlock', icon: '🔓', name: '첫 해독', desc: '처음으로 보관함 자물쇠를 풀었다', test: (s) => s.unlocks >= 1 },
  { id: 'read-10', icon: '📬', name: '10통 읽음', desc: '서로 다른 편지 10통을 읽었다', test: (s) => s.readCount >= 10 },
  { id: 'read-100', icon: '📮', name: '100통 읽음', desc: '서로 다른 편지 100통을 읽었다', test: (s) => s.readCount >= 100 },
  { id: 'night-owl', icon: '🦉', name: '새벽 3시의 독자', desc: '새벽 3시대에 편지를 읽었다. 주무세요', test: (s) => s.nightReads >= 1 },
  { id: 'attend-7', icon: '📅', name: '연속 7일 출석', desc: '7일 연속으로 보관함을 열었다', test: (s) => s.visitStreak >= 7 },
  { id: 'time-traveler', icon: '⏳', name: '시간 여행자', desc: '도착한 지 1년이 넘은 편지를 열었다', test: (s) => s.oldReads >= 1 },
  { id: 'dice-10', icon: '🎲', name: '운명론자', desc: '랜덤으로 편지를 10번 뽑았다', test: (s) => s.randoms >= 10 },
  { id: 'konami', icon: '🎮', name: '↑↑↓↓←→←→BA', desc: '숨은 커맨드를 찾아냈다', secret: true, test: (s) => s.konami >= 1 },
];
