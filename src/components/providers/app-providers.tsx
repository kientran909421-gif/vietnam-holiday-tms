"use client";

import * as React from "react";
import { ThemeProvider } from "next-themes";

export type BusinessLineFilter = "ALL" | "DOMESTIC" | "INBOUND";

interface BusinessLineContextValue {
  businessLine: BusinessLineFilter;
  setBusinessLine: (value: BusinessLineFilter) => void;
}

const BusinessLineContext = React.createContext<BusinessLineContextValue>({
  businessLine: "ALL",
  setBusinessLine: () => {},
});

export function useBusinessLine() {
  return React.useContext(BusinessLineContext);
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [businessLine, setBusinessLine] = React.useState<BusinessLineFilter>("ALL");

  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
      <BusinessLineContext.Provider value={{ businessLine, setBusinessLine }}>
        {children}
      </BusinessLineContext.Provider>
    </ThemeProvider>
  );
}
