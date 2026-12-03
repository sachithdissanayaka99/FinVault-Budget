import React, { createElement, Fragment } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import * as SheetJS from "xlsx";
import {
  Button,
  CssBaseline,
  IconButton,
  NativeSelect,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableFooter,
  TableHead,
  TableRow,
  TextField,
  ThemeProvider,
  createTheme
} from "@mui/material";
import "./mui-overrides.css";

window.XLSX = SheetJS;

const theme = createTheme({
  palette: {
    mode: "light",
    primary: { main: "#1976d2", dark: "#125da5", light: "#e3f2fd" },
    secondary: { main: "#2e7d32", dark: "#1b5e20", light: "#e8f5e9" },
    success: { main: "#2e7d32" },
    warning: { main: "#ed9b16" },
    error: { main: "#c62828" },
    background: { default: "#f4f8fc", paper: "#ffffff" },
    text: { primary: "#17324d", secondary: "#5b7085" }
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    button: { fontWeight: 600, textTransform: "none" }
  },
  components: {
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiPaper: { defaultProps: { elevation: 0 } },
    MuiTableCell: {
      styleOverrides: {
        head: { backgroundColor: "#eaf4fc", color: "#31566f", fontWeight: 700 },
        root: { borderColor: "#e3ebf2" }
      }
    },
    MuiTableRow: { styleOverrides: { root: { "&:hover": { backgroundColor: "#f5faff" } } }
    }
  }
});

function eventHandler(node, name) {
  const source = node.getAttribute(name);
  if (!source) return undefined;
  const handler = new Function("event", source);
  return event => handler.call(event.currentTarget, event.nativeEvent);
}

function styleObject(value) {
  return Object.fromEntries(value.split(";").map(declaration => {
    const split = declaration.indexOf(":");
    if (split < 0) return null;
    const rawName = declaration.slice(0, split).trim();
    const name = rawName.startsWith("--")
      ? rawName
      : rawName.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    return [name, declaration.slice(split + 1).trim()];
  }).filter(Boolean));
}

function reactProps(node) {
  const props = {};
  for (const attribute of node.attributes) {
    const name = attribute.name;
    if (name.startsWith("on") || name === "selected" || name === "value" || name === "checked") continue;
    const key = {
      class: "className",
      for: "htmlFor",
      tabindex: "tabIndex",
      autocomplete: "autoComplete",
      autocapitalize: "autoCapitalize",
      autocorrect: "autoCorrect",
      spellcheck: "spellCheck",
      "stroke-width": "strokeWidth",
      "stroke-linecap": "strokeLinecap",
      "stroke-linejoin": "strokeLinejoin",
      "fill-rule": "fillRule",
      "clip-rule": "clipRule"
    }[name] || name;
    props[key] = name === "style" ? styleObject(attribute.value) : attribute.value;
  }
  if (node.hasAttribute("onclick")) props.onClick = eventHandler(node, "onclick");
  if (node.hasAttribute("onsubmit")) props.onSubmit = eventHandler(node, "onsubmit");
  if (node.hasAttribute("oninput")) props.onInput = eventHandler(node, "oninput");
  if (node.hasAttribute("onchange")) props.onChange = eventHandler(node, "onchange");
  if (node.hasAttribute("onkeydown")) props.onKeyDown = eventHandler(node, "onkeydown");
  if (node.hasAttribute("onkeyup")) props.onKeyUp = eventHandler(node, "onkeyup");
  return props;
}

function childrenOf(node) {
  const tableStructure = /^(TABLE|THEAD|TBODY|TFOOT|TR|COLGROUP)$/.test(node.tagName);
  return Array.from(node.childNodes)
    .filter(child => !(tableStructure && child.nodeType === Node.TEXT_NODE && !child.nodeValue.trim()))
    .map((child, index) => toReact(child, index));
}

function buttonElement(node, key) {
  const props = reactProps(node);
  const classes = node.className;
  const isIconButton = /(^|\s)(close-x|chat-hdr-btn|chat-send-btn|chat-fab|notification-btn)(\s|$)/.test(classes);
  const variant = classes.includes("btn-outline") ? "outlined"
    : classes.includes("drawer-item") || classes.includes("nav-item") || classes.includes("chat-link-btn") ? "text"
      : "contained";
  const color = classes.includes("btn-danger") || classes.includes("chat-link-btn del") ? "error"
    : classes.includes("btn-warn") ? "warning"
      : classes.includes("btn-success") ? "success"
        : classes.includes("drawer-item") || classes.includes("nav-item") ? "inherit"
          : "primary";
  const isChatFab = classes.includes("chat-fab");

  delete props.onSubmit;
  const Component = isIconButton ? IconButton : Button;
  const componentProps = {
    ...props,
    key,
    color: isIconButton ? "inherit" : color,
    size: classes.includes("btn-xs") || isIconButton ? "small" : "medium",
    ...(isIconButton ? {} : { variant }),
    ...(classes.includes("drawer-item") ? { fullWidth: true, sx: { justifyContent: "flex-start", textAlign: "left" } } : {}),
    ...(isChatFab ? {
      sx: {
        position: "fixed",
        right: "16px",
        bottom: classes.includes("admin-pos") ? "20px" : "calc(80px + env(safe-area-inset-bottom, 0px))",
        zIndex: 48,
        width: "48px",
        height: "48px"
      }
    } : {})
  };
  return createElement(Component, componentProps, childrenOf(node));
}

function textFieldElement(node, key, multiline = false) {
  const props = reactProps(node);
  const inputProps = {
    id: props.id,
    name: props.name,
    required: props.required,
    disabled: props.disabled,
    autoComplete: props.autoComplete,
    "aria-label": props["aria-label"],
    "aria-describedby": props["aria-describedby"],
    onInput: props.onInput
  };
  for (const name of ["min", "max", "step", "list", "autoCapitalize", "autoCorrect", "spellCheck"]) {
    if (props[name] !== undefined) inputProps[name] = name === "spellCheck" ? props[name] === "true" : props[name];
    delete props[name];
  }
  ["id", "name", "required", "disabled", "autoComplete", "aria-label", "aria-describedby", "onInput"].forEach(name => delete props[name]);
  const value = node.value;
  const type = props.type || "text";
  delete props.type;
  delete props.defaultValue;
  return createElement(TextField, {
    ...props,
    key,
    type,
    defaultValue: value,
    multiline,
    rows: multiline && node.rows ? node.rows : undefined,
    size: "small",
    variant: "outlined",
    fullWidth: node.type !== "month",
    inputProps
  });
}

function selectElement(node, key) {
  const props = reactProps(node);
  const inputProps = {
    id: props.id,
    name: props.name,
    required: props.required,
    disabled: props.disabled,
    "aria-label": props["aria-label"]
  };
  ["id", "name", "required", "disabled", "aria-label"].forEach(name => delete props[name]);
  return createElement(
    NativeSelect,
    {
      ...props,
      key,
      defaultValue: node.value,
      variant: "outlined",
      inputProps
    },
    childrenOf(node)
  );
}

function toReact(node, key) {
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue;
  if (node.nodeType !== Node.ELEMENT_NODE) return null;

  const tag = node.tagName.toLowerCase();
  if (tag === "button") return buttonElement(node, key);
  if (tag === "input") {
    if (node.type === "hidden") {
      const props = reactProps(node);
      props.defaultValue = node.value;
      return createElement("input", { ...props, key });
    }
    return textFieldElement(node, key);
  }
  if (tag === "textarea") return textFieldElement(node, key, true);
  if (tag === "select") return selectElement(node, key);

  const props = reactProps(node);
  if (tag === "option" && node.hasAttribute("value")) props.value = node.getAttribute("value");
  if (tag === "label" && !node.hasAttribute("for")) {
    const control = node.parentElement?.querySelector("input[id],select[id],textarea[id]");
    if (control) props.htmlFor = control.id;
  }
  props.key = key;
  if (["area", "base", "br", "col", "embed", "hr", "img", "link", "meta", "param", "source", "track", "wbr"].includes(tag)) {
    return createElement(tag, props);
  }
  const children = childrenOf(node);
  if (tag === "table") {
    return createElement(
      TableContainer,
      { key, sx: { width: "100%" } },
      createElement(Table, { ...props, role: "table", size: "small", sx: { minWidth: { xs: 0, sm: 560 } } }, children)
    );
  }
  const tableComponents = {
    thead: TableHead,
    tbody: TableBody,
    tfoot: TableFooter,
    tr: TableRow,
    th: TableCell,
    td: TableCell
  };
  if (tableComponents[tag]) {
    const Component = tableComponents[tag];
    if (tag === "th") {
      props.component = "th";
      if (/^actions?$/i.test(node.textContent.trim())) {
        props.className = `${props.className || ""} table-action-heading`;
      }
    }
    if (tag === "td") props.component = "td";
    props.role = { thead: "rowgroup", tbody: "rowgroup", tfoot: "rowgroup", tr: "row", th: "columnheader", td: "cell" }[tag];
    if (tag === "td") {
      const heading = node.closest("table")?.querySelector("thead tr")?.children[node.cellIndex];
      props["data-label"] = heading?.textContent.trim() || "";
      if (node.querySelector("button")) {
        props.className = `${props.className || ""} table-action-cell`;
        return createElement(Component, props, createElement("div", { className: "table-actions" }, children));
      }
    }
    return createElement(Component, props, children);
  }
  if (node.classList.contains("card") || node.classList.contains("auth-card") ||
      node.classList.contains("kpi") || node.classList.contains("item-box") ||
      node.classList.contains("modal-sheet") || node.classList.contains("drawer-panel") ||
      node.classList.contains("chat-panel")) {
    return createElement(Paper, { ...props, variant: "outlined", sx: { backgroundImage: "none" } }, children);
  }
  return createElement(tag, props, children);
}

function mountDynamicElement(element, roots) {
  if (!element.isConnected || element.closest("[data-mui-root]")) return;
  const host = document.createElement("span");
  host.dataset.muiRoot = "true";
  host.style.display = "contents";
  element.replaceWith(host);
  const root = createRoot(host);
  roots.set(host, root);
  root.render(toReact(element, "dynamic"));
}

async function start() {
  const rootElement = document.getElementById("app-root");
  const shell = document.getElementById("app-shell");
  const app = createRoot(rootElement);
  const roots = new WeakMap();
  flushSync(() => {
    app.render(
      createElement(ThemeProvider, { theme },
        createElement(Fragment, null,
          createElement(CssBaseline),
          createElement("div", { className: "mui-app-shell" },
            ...Array.from(shell.content.childNodes).map((node, index) => toReact(node, index))
          )
        )
      )
    );
  });

  const observer = new MutationObserver(records => {
    records.forEach(record => {
      record.removedNodes.forEach(node => {
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        const hosts = [];
        if (node.matches("[data-mui-root]")) hosts.push(node);
        hosts.push(...node.querySelectorAll("[data-mui-root]"));
        hosts.forEach(host => {
          const mounted = roots.get(host);
          if (mounted) {
            mounted.unmount();
            roots.delete(host);
          }
        });
      });
      record.addedNodes.forEach(node => {
        if (node.nodeType === Node.ELEMENT_NODE) mountDynamicElement(node, roots);
      });
    });
  });
  observer.observe(rootElement, { childList: true, subtree: true });

  await import("../js/main.js");
  const { restoreSession } = await import("../js/modules/auth.js");
  await restoreSession();
}

start().catch(error => {
  console.error("FinVault startup failed:", error);
  const root = document.getElementById("app-root");
  root.textContent = `Unable to load the workspace: ${error.message}`;
});
