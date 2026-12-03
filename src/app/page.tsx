'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { SheepArt } from '@/components/Card';
import { Btn } from '@/components/Modal';
import { api, saveName, saveSeat, savedName } from '@/lib/client';

export default function Home() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setName(savedName()), []);

  async function createRoom(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      saveName(name.trim());
      const seat = await api.create(name.trim());
      saveSeat(seat);
      router.push(`/sala/${seat.code}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  function joinRoom(e: React.FormEvent) {
    e.preventDefault();
    const c = code.trim().toUpperCase();
    if (!/^[A-Z]{5}$/.test(c)) return setError('El código tiene 5 letras.');
    if (name.trim()) saveName(name.trim());
    router.push(`/sala/${c}`);
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center gap-6 p-4">
      <div className="text-center text-white drop-shadow">
        <div className="mx-auto flex w-64 justify-center gap-1">
          {['pirate', 'astro', 'chef'].map((t) => (
            <SheepArt key={t} type={t} className="h-16 w-20" />
          ))}
        </div>
        <h1 className="text-4xl font-black">Rebaño Disfrazado</h1>
        <p className="mt-1">Junta rebaños de ovejas disfrazadas y sabotea los de tus amigos. 2–6 jugadores.</p>
      </div>

      <div className="w-full space-y-5 rounded-3xl bg-amber-50 p-6 shadow-2xl">
        <label className="block">
          <span className="text-sm font-bold">Tu nombre</span>
          <input
            className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2"
            value={name}
            maxLength={20}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ej.: Lucía"
          />
        </label>

        <form onSubmit={createRoom}>
          <Btn type="submit" className="w-full py-3 text-base" disabled={busy || !name.trim()}>
            Crear sala
          </Btn>
          <p className="mt-1 text-center text-xs text-stone-500">Te daremos un código de 5 letras para compartir.</p>
        </form>

        <form onSubmit={joinRoom} className="flex gap-2">
          <input
            className="w-full rounded-xl border border-stone-300 px-3 py-2 font-mono uppercase tracking-widest"
            value={code}
            maxLength={5}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="CÓDIGO"
            aria-label="Código de sala"
          />
          <Btn type="submit" variant="secondary" disabled={code.trim().length !== 5}>
            Unirse
          </Btn>
        </form>

        {error && <p className="rounded-lg bg-red-100 px-3 py-2 text-sm text-red-800">{error}</p>}

        <div className="border-t border-stone-200 pt-4 text-center">
          <Link href="/local" className="text-sm font-bold underline">
            O juega en esta PC (local, con bots opcionales)
          </Link>
        </div>
      </div>
    </main>
  );
}
