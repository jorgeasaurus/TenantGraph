import { AlertTriangle, PlayCircle, RotateCw } from 'lucide-react';

type AppFallbackScreenProps = {
  title: string;
  message: string;
  onReload?: () => void;
};

export function AppFallbackScreen({ title, message, onReload }: AppFallbackScreenProps) {
  const handleReload = () => {
    if (onReload) {
      onReload();
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  return (
    <main className="signin-screen">
      <section className="signin-panel" role="alert">
        <div className="brand-mark">
          <AlertTriangle size={28} />
        </div>
        <p className="eyebrow">Tenant Graph recovery</p>
        <h1>{title}</h1>
        <p>{message}</p>
        <div className="landing-action-stack">
          <button className="primary-action" type="button" onClick={handleReload}>
            <RotateCw size={18} />
            Reload Tenant Graph
          </button>
          <a className="secondary-action" href="/?sampleTenant=1">
            <PlayCircle size={18} />
            Open Sample Tenant
          </a>
        </div>
      </section>
    </main>
  );
}
