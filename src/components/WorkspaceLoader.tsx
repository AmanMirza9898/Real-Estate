"use client";

import dynamic from "next/dynamic";

// The workspace reads localStorage and WebGL, so render it on the client only.
const Workspace = dynamic(() => import("./Workspace"), {
  ssr: false,
  loading: () => (
    <div className="flex h-dvh items-center justify-center text-sm text-slate-500">Loading Naksha3D…</div>
  ),
});

export default function WorkspaceLoader() {
  return <Workspace />;
}
