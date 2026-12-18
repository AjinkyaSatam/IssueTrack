import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';
// Google requires a referrer on localhost. Action-link secrets live only in URL fragments.
document.querySelector<HTMLMetaElement>('meta[name="referrer"]')!.content =
  (import.meta as ImportMeta & {env:{DEV:boolean}}).env.DEV ? 'no-referrer-when-downgrade' : 'strict-origin-when-cross-origin';
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
