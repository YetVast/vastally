"use client";

import { useState } from "react";
import Link from "next/link";
import { unitPaths } from "@/lib/vmv/unit-paths";
import { AddProfileModal } from "./AddProfileModal";

interface AddProfileModalTriggerProps {
  unitSlug: string;
  className?: string;
  style?: React.CSSProperties;
  isPrivateMode?: boolean;
  children: React.ReactNode;
}

export function AddProfileModalTrigger({
  unitSlug,
  className,
  style,
  isPrivateMode = false,
  children,
}: AddProfileModalTriggerProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Link
        href={unitPaths(unitSlug).addProfile}
        className={className}
        style={style}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
            return;
          }
          e.preventDefault();
          setOpen(true);
        }}
      >
        {children}
      </Link>
      <AddProfileModal
        open={open}
        onClose={() => setOpen(false)}
        unitSlug={unitSlug}
        isPrivateMode={isPrivateMode}
      />
    </>
  );
}
