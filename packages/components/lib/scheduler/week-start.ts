import type { Weekday } from './types';

const notImplemented = (): never => {
    throw new Error('not implemented');
};

export const weekStartFor: (locale: string) => Weekday = notImplemented;
