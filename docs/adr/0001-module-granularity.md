# 1. Module vs section granularity

Status: accepted

## Context

The outline (`src/lib/outline.ts`) is aimed at system design interview prep: the System Design Primer plus the topics interviewers commonly ask about. New topics keep coming up (GraphQL, gRPC, webhooks, serverless, vector clocks), and each one could become a module of its own.

## Decision

A topic is a **module** when it's a concept you'd reason about for five minutes or more in an interview. A choice between alternatives (REST, gRPC or GraphQL; polling, SSE or WebSockets) is a **section** inside a parent module.

When a folded-in topic is one people look for by name, the parent module's title names it, so the sidebar and ⌘K search can find it. For example: "API design: REST, gRPC and GraphQL".

## Consequences

- GraphQL, gRPC and webhooks live in `api-design`. Isolation levels live in `relational-and-acid`. Serverless lives in `monolith-vs-microservices`. Vector clocks live in `consistency-patterns`.
- Before adding a module, check whether it's really a section of an existing one.
