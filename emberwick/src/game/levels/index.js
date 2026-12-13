// The stages, in play order. The level format is documented in build.js.
import stage1 from './stage1.js';
import stage2 from './stage2.js';
import stage3 from './stage3.js';
import crown from './crown.js';
import testroom from './testroom.js';

export const LEVELS = [stage1, stage2, stage3, crown];
export const TESTROOM = testroom;
