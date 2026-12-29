import { HeadlessMantineProvider } from '@mantine/core';
import '@fontsource/figtree/400.css';
import '@fontsource/figtree/500.css';
import '@fontsource/figtree/600.css';
import '@fontsource/figtree/700.css';
import '@fontsource/sorts-mill-goudy/400.css';
import '@nightwatch/components/styles.css';
import './app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app.tsx';
import { listen } from './store.ts';

listen();
const root = document.getElementById('root');
if (root)
  createRoot(root).render(
    <StrictMode>
      <HeadlessMantineProvider>
        <App />
      </HeadlessMantineProvider>
    </StrictMode>,
  );
