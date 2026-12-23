import { hydrateRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { messagesT } from './i18n.tsx';

// 서버가 그린 화면을 이어받는다. 화면 이름, 데이터, 문구는 서버가 페이지의 JSON 블록에 실어 준다.
const { screen, props, messages } = JSON.parse(document.getElementById('ui-data')!.textContent!) as { screen: string; props: object; messages: Record<string, string> };
hydrateRoot(document.getElementById('app')!, <App screen={screen} props={props} t={messagesT(messages)} />);
