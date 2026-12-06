import { useEffect, useState } from 'react';

export function greetingForHour(hour: number): string {
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

export function Greeting({ name }: { name?: string | null }) {
  const [hour, setHour] = useState(() => new Date().getHours());
  useEffect(() => {
    const timer = window.setInterval(() => setHour(new Date().getHours()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return <h1 className="greeting">{greetingForHour(hour)}{name ? `, ${name}` : ''}</h1>;
}
