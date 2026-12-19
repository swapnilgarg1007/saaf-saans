import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/anek-latin/standard.css";
import "@fontsource/anek-devanagari/devanagari-400.css";
import "@fontsource/anek-devanagari/devanagari-700.css";
import "./styles.css";
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);
