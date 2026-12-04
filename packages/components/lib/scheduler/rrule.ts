import type { RRule } from './types';

const notImplemented = (): never => {
    throw new Error('not implemented');
};

export const parseRRule: (text: string) => RRule = notImplemented;
export const formatRRule: (rule: RRule) => string = notImplemented;
