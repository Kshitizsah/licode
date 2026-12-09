import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { installApiFetchBase } from './utils/apiConfig';

installApiFetchBase();

createRoot(document.getElementById('root')!).render(<App />);
