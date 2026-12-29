# Yaffa Roadmap 3.0

## Core Runtime & Architecture
- [ ] **SSR + Declarative Shadow DOM Hydration** — Server-render `<template shadowrootmode="open">` and hydrate client-side without recreating DOM nodes.
- [ ] **In-Page DevTools Overlay** — Visual component tree, live state editor, route inspector, DI graph, and render profiler powered by `window.__YAFFA__`.

## Router & Data
- [ ] **build-in websocket support**: next to HttpClient also have a WebsocketClient which handles back-and-forth between a ws server and connected components
- [ ] **Auto-detect API routes**: generate api contracts based on an openApi schema or manual json schema (specify which fields are mandatory for generation so it can be strongly typed), when a user provides a schema api calls should be validated that they in fact follow the schema. Provide typesafe requests based on the schema
