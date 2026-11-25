"use client";

import { useEffect, useRef } from "react";
import { onDisconnect, onValue, push, ref, remove, set } from "firebase/database";
import { getDb } from "@/lib/firebase";

const SESSIONS_PATH = "lightshow/sessions";

export function useAudiencePresence(enabled: boolean) {
  const sessionRef = useRef<ReturnType<typeof ref> | null>(null);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const db = getDb();
    const sessionsListRef = ref(db, SESSIONS_PATH);
    const connectedRef = ref(db, ".info/connected");

    // Listen to Firebase client connection status
    const unsubscribe = onValue(connectedRef, (snapshot) => {
      // Whenever the connection is active (initial join OR reconnect after network blip)
      if (snapshot.val() === true) {
        if (!sessionRef.current) {
          sessionRef.current = push(sessionsListRef);
        }

        // Ensure server cleans up session if socket drops or tab closes
        onDisconnect(sessionRef.current).remove();

        // Register session in Realtime Database
        void set(sessionRef.current, {
          joinedAt: Date.now(),
        });
      }
    });

    return () => {
      unsubscribe();

      if (sessionRef.current) {
        void remove(sessionRef.current).catch(() => undefined);
        sessionRef.current = null;
      }
    };
  }, [enabled]);
}
