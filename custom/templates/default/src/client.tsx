import { createRoot } from "react-dom/client";
import { RouterProvider } from "@tanstack/react-router";
import { getRouter } from "./router";
import "./styles.css";

const root = document.getElementById("tx-root");
if (root) createRoot(root).render(<RouterProvider router={getRouter()} />);
