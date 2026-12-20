import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@xyflow/react/dist/style.css';
import '@fontsource-variable/dm-sans';
import '@fontsource/kalam/400.css';
import '@fontsource/kalam/700.css';
import './tema.css';
import './estilo.css';
import { App } from './App';
import { iniciarTema } from './tema';

iniciarTema();

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
