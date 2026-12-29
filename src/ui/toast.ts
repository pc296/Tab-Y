import { createContext, use } from 'react';

export interface Toast {
  text: string;
  bad?: boolean;
  action?: { label: string; run: () => void };
}
export const ToastContext = createContext<(t: Toast) => void>(() => {});
export const useToast = () => use(ToastContext);
