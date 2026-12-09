import { createRoot } from 'react-dom/client';
import App from './App';
import AuthGate from './components/AuthGate';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Application root element not found.');
createRoot(rootElement).render(
  <AuthGate>
    <App />
  </AuthGate>
);
