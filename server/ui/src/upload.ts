/**
 * 블록 폴더 바로 아래에 파일 하나를 올리는 요청. hashes 는 지금 있는 파일 이름 → 해시로, 화면을 연 뒤 남이 바꾼 파일을 덮지 않게 한다.
 * macOS 브라우저는 한글 파일 이름을 NFD 로 준다. 서버의 경로와 해시 표는 NFC 다.
 */
export function uploadRequest(dir: string, hashes: Record<string, string>, file: { name: string }, message: string) {
  const name = file.name.normalize('NFC');
  return {
    url: `/upload/${`${dir}/${name}`.split('/').map(encodeURIComponent).join('/')}`,
    headers: { 'Content-Type': 'application/octet-stream', 'X-Base-Hash': Object.hasOwn(hashes, name) ? hashes[name] : 'none', 'X-Message': encodeURIComponent(message) },
  };
}
