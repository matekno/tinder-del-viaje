"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { setMember } from "@/lib/client";
import { Avatar } from "./Avatar";

type Props = { title: string; back?: string; member?: string | null; members: string[]; right?: React.ReactNode };

export function PhoneHeader({ title, back, member, members, right }: Props) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <header className="relative z-30 flex h-14 shrink-0 items-center gap-2 px-3">
      {back ? (
        <Link href={back} className="flex h-10 w-10 items-center justify-center rounded-full bg-white/5 text-xl" aria-label="Volver">
          ‹
        </Link>
      ) : (
        <span className="w-1" />
      )}
      <h1 className="min-w-0 flex-1 truncate font-display text-lg font-bold">{title}</h1>
      {right}
      {member && (
        <div className="relative">
          <button onClick={() => setOpen((o) => !o)} aria-label="Menú">
            <Avatar name={member} members={members} size="sm" />
          </button>
          {open && (
            <div className="absolute right-0 top-10 w-52 overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
              <div className="px-4 py-3 text-sm text-muted">
                Estás como <b className="text-white">{member}</b>
              </div>
              <button
                className="w-full border-t border-line px-4 py-3 text-left text-sm font-semibold"
                onClick={() => {
                  setOpen(false);
                  setMember(null);
                  router.push("/");
                }}
              >
                Cambiar de persona
              </button>
            </div>
          )}
        </div>
      )}
    </header>
  );
}
