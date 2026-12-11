import type { Transition, Variants } from "framer-motion";

export const popSpring: Transition = { type: "spring", stiffness: 420, damping: 22, mass: 0.8 };

/** Spring "pop": scale .88 → 1 with slight overshoot (~350ms). */
export const pop: Variants = {
  hidden: { opacity: 0, scale: 0.88 },
  show: { opacity: 1, scale: 1, transition: popSpring },
};

/** Panels slide up 30px and fade in. */
export const slideUp: Variants = {
  hidden: { opacity: 0, y: 30 },
  show: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 260, damping: 26 } },
};

export const stagger = (step = 0.06, delay = 0): Variants => ({
  hidden: {},
  show: { transition: { staggerChildren: step, delayChildren: delay } },
});
