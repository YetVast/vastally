"use client";

import { useState } from "react";
import Link from "next/link";
import { onPlainClick } from "@/lib/ui/plain-click";
import { unitPaths } from "@/lib/vmv/unit-paths";
import { AddProfileModal } from "./AddProfileModal";

interface AddProfileLinkProps {
  unitSlug: string;
  className?: string;
  children: React.ReactNode;
}

/** Opens the ways to add a profile in a window, or as a page when opened in a new tab. */
export function AddProfileLink({ unitSlug, className, children }: AddProfileLinkProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Link
        href={unitPaths(unitSlug).addProfile}
        className={className}
        onClick={onPlainClick(() => setOpen(true))}
      >
        {children}
      </Link>
      <AddProfileModal open={open} onClose={() => setOpen(false)} unitSlug={unitSlug} />
    </>
  );
}
