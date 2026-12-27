"use client";

import { useRef, useState, useTransition } from "react";
import { ArrowLeft, Camera, LogOut, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { updateProfile } from "@/app/actions";
import { MemberAvatar } from "@/components/member-avatar";
import { NavLink } from "@/components/nav-progress";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Member } from "@/lib/types";

/** Center-crop and compress a picked image to a 256×256 JPEG data URL (~15–25 KB). */
async function compressAvatar(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Couldn't read that image."));
      el.src = url;
    });
    const size = 256;
    const side = Math.min(img.width, img.height);
    const sx = (img.width - side) / 2;
    const sy = (img.height - side) / 2;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable.");
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
    return canvas.toDataURL("image/jpeg", 0.84);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ProfileView({ viewer }: { viewer: Member }) {
  const [name, setName] = useState(viewer.display_name);
  const [avatar, setAvatar] = useState<string | null>(viewer.avatar_url);
  const [pending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const dirty = name.trim() !== viewer.display_name || avatar !== viewer.avatar_url;

  const onFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Pick an image file.");
      return;
    }
    try {
      const dataUrl = await compressAvatar(file);
      setAvatar(dataUrl);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't process image.");
    }
  };

  const onSave = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await updateProfile({ display_name: name, avatar_url: avatar });
      if (!res.ok) toast.error(res.error);
      else toast.success("Profile updated");
    });
  };

  return (
    <div className="mx-auto max-w-md space-y-6">
      <header className="flex items-center gap-3">
        <Button asChild variant="ghost" size="icon-sm" className="-ml-2">
          <NavLink href="/settings" aria-label="Back to Settings">
            <ArrowLeft className="size-4" />
          </NavLink>
        </Button>
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-foreground">Profile</h1>
      </header>

      <form onSubmit={onSave} className="space-y-6 rounded-3xl border border-border/80 bg-card p-5 shadow-xs">
        <div className="flex flex-col items-center gap-3">
          <div className="relative">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              aria-label="Change profile photo"
              className="group relative rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <MemberAvatar name={name || viewer.display_name} src={avatar} className="size-24 text-2xl" />
              <span className="absolute right-0 bottom-0 flex size-8 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-xs transition-transform group-hover:scale-105">
                <Camera className="size-4" />
              </span>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              onChange={onFileChange}
              className="hidden"
            />
          </div>

          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="xs" onClick={() => fileRef.current?.click()}>
              {avatar ? "Change photo" : "Add photo"}
            </Button>
            {avatar && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="text-muted-foreground hover:text-negative"
                onClick={() => setAvatar(null)}
              >
                <Trash2 className="size-3.5" />
                <span>Remove</span>
              </Button>
            )}
          </div>
        </div>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="profile-name">Name</Label>
            <Input
              id="profile-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={40}
              className="h-11"
              required
            />
          </div>

          <div className="flex items-center justify-between rounded-lg bg-muted/50 px-3.5 py-2.5 text-xs">
            <span className="truncate text-muted-foreground">{viewer.email}</span>
            <span className="ml-2 shrink-0 rounded-full bg-card px-2 py-0.5 font-medium text-foreground ring-1 ring-border">
              {viewer.role}
            </span>
          </div>
        </div>

        <Button type="submit" size="lg" className="w-full" disabled={pending || !dirty}>
          {pending ? "Saving…" : "Save"}
        </Button>
      </form>

      <form action="/auth/signout" method="post">
        <Button type="submit" variant="outline" size="lg" className="w-full text-negative hover:text-negative">
          <LogOut className="size-4" />
          <span>Sign out</span>
        </Button>
      </form>
    </div>
  );
}
