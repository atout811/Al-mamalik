import { RESOURCES } from '@mamalik/shared';

export function App() {
  return (
    <main style={{ maxWidth: 430, margin: '0 auto', padding: 16, fontFamily: 'system-ui, sans-serif' }}>
      <h1>الممالك</h1>
      <ul>
        {RESOURCES.map((r) => (
          <li key={r.id}>{r.nameAr}</li>
        ))}
      </ul>
    </main>
  );
}
