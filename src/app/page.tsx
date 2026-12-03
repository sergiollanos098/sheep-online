import Link from 'next/link';
import { SheepArt } from '@/components/Card';

export default function Home() {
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
      <div className="w-full rounded-3xl bg-amber-50 p-6 shadow-2xl">
        <Link href="/local" className="block rounded-xl border-b-4 border-amber-700 bg-amber-500 px-4 py-3 text-center font-bold hover:bg-amber-400">
          Jugar en esta PC (local)
        </Link>
      </div>
    </main>
  );
}
