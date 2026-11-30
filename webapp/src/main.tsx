import { createRoot } from 'react-dom/client';
import { lazy, Suspense, useEffect, useState } from 'react';
import '@fontsource-variable/dm-sans';
import './styles.css';

const isAdmin = location.pathname.startsWith('/admin');
const Page = lazy(() => (isAdmin ? import('./admin/Admin') : import('./study/Study')));

function App() {
  const [narrow, setNarrow] = useState(window.innerWidth < 700);
  useEffect(() => {
    const on = () => setNarrow(window.innerWidth < 700);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return (
    <>
      {narrow && !isAdmin && <div className="narrow"><h1>Please use a computer</h1><p>This study needs a laptop or desktop screen. If you are on a computer, make the window wider.</p></div>}
      <div hidden={narrow && !isAdmin}>
        <Suspense fallback={<main><p>Loading…</p></main>}><Page /></Suspense>
      </div>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
