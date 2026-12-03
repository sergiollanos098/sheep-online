'use client';

export function Modal({
  title,
  children,
  onClose,
  wide,
}: {
  title: string;
  children: React.ReactNode;
  onClose?: () => void;
  wide?: boolean;
}) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-3" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`max-h-[90vh] w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} overflow-auto rounded-2xl bg-amber-50 p-4 shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="text-lg font-bold">{title}</h2>
          {onClose && (
            <button className="rounded-full px-2 text-xl leading-none text-stone-500 hover:bg-stone-200" onClick={onClose} aria-label="Cerrar">
              ×
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

export function Btn({
  children,
  onClick,
  disabled,
  variant = 'primary',
  title,
  className = '',
  type = 'button',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  title?: string;
  className?: string;
  type?: 'button' | 'submit';
}) {
  const v = {
    primary: 'bg-amber-500 hover:bg-amber-400 text-stone-900 border-amber-700',
    secondary: 'bg-white hover:bg-stone-100 text-stone-800 border-stone-300',
    danger: 'bg-red-600 hover:bg-red-500 text-white border-red-800',
    ghost: 'bg-transparent hover:bg-white/20 text-current border-transparent',
  }[variant];
  return (
    <button
      type={type}
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`rounded-xl border-b-4 px-3 py-1.5 text-sm font-bold shadow-sm transition active:translate-y-0.5 active:border-b-2 disabled:cursor-not-allowed disabled:opacity-40 ${v} ${className}`}
    >
      {children}
    </button>
  );
}
