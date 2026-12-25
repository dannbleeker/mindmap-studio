import { useEffect, useState } from "react";
import { todayISO } from "./taskDate";

/** Today's date, "YYYY-MM-DD", which changes at midnight in an app that stays open: what is overdue
 *  depends on it. A sleeping or hidden tab catches up when it is back. */
export function useToday(): string {
  const [today, setToday] = useState(todayISO);
  useEffect(() => {
    const check = () => setToday(todayISO());
    const timer = setInterval(check, 60_000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return today;
}
