import type { Metadata } from "next";

import { ThemeTransitionDemo } from "@/components/theme-transition-demo";

export const metadata: Metadata = {
  title: "Light and dark preview",
  robots: { index: false, follow: false },
};

const ThemeTransitionPage = () => <ThemeTransitionDemo />;

export { ThemeTransitionPage as default };
