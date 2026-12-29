import { liveQuery } from 'dexie';
import { useEffect, useRef, useState } from 'react';

/** Re-runs a database read whenever the data behind it changes. */
export function useLiveQuery<T>(query: () => Promise<T>): T | undefined {
  const [value, setValue] = useState<T>();
  const q = useRef(query);
  useEffect(() => {
    const sub = liveQuery(() => q.current()).subscribe({ next: setValue, error: console.error });
    return () => sub.unsubscribe();
  }, []);
  return value;
}
