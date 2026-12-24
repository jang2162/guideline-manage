// 글자판의 판정. 옛 화면(app.js)과 새 화면(server/ui)이 함께 쓴다. DOM 을 만지지 않는다.

/**
 * 한글을 조합하는 중의 키인가. 그때의 Enter 와 Escape 는 글자를 정하거나 취소하는 것이다.
 * Safari 는 조합이 끝났다고 먼저 알린 뒤 그 키를 보내, isComposing 이 거짓이고 keyCode 229 만 남는다.
 * @param {{ isComposing: boolean, keyCode: number }} event
 */
export const isComposingKey = event => event.isComposing || event.keyCode === 229;
