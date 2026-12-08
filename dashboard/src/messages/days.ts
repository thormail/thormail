const DAY_MS = 86_400_000;

/** The server only sends the days with messages, and a chart needs all of them. */
export function fillDays<Day extends { date: string }>(days: Day[], count: number, now: Date, empty: Omit<Day, 'date'>): Day[] {
    const today = now.toISOString().slice(0, 10);
    // The database can already be in the next day.
    const last = days.reduce((latest, { date }) => date > latest ? date : latest, today);
    return Array.from({ length: count }, (_, index) => {
        const date = new Date(Date.parse(last) - (count - 1 - index) * DAY_MS).toISOString().slice(0, 10);
        return days.find(day => day.date === date) ?? { ...empty, date } as Day;
    });
}

/** The top of a chart is a number that is easy to read: 1, 2 or 5 with zeros. */
export function roundUp(value: number): number {
    if (value <= 1) return 1;
    const unit = 10 ** Math.floor(Math.log10(value));
    return unit * ([1, 2, 5].find(step => step * unit >= value) ?? 10);
}
