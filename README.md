# SQL Transponder

An experimental chat application where an AI communicates exclusively through SQL queries. The AI speaks only SQL - no natural language responses allowed!

## Concept

The SQL Transponder is a unique take on AI chat interfaces. Instead of responding in natural language, the AI assistant can only execute SQL queries against a SQLite database. To "speak" to humans, the AI inserts data into a `visual_output` table, which is then rendered in a visual sandbox on the frontend.

### How It Works

1. **User sends a message** via the chat interface
2. **LLM generates SQL** to express schemas, data, relationships, and analysis
3. **Server executes the SQL** against a SQLite database
4. **Visual sandbox renders the results** from the `visual_output` table

The AI must be creative with SQL to communicate - using INSERT statements to create messages, storing context in tables.

## Features

- **SQL-only AI responses**: The LLM is constrained to output only valid SQL statements
- **Visual sandbox**: See the AI's responses rendered from SQL table data
- **Real-time SQL execution**: Watch queries execute in real-time
- **Built-in knowledge base**: The AI can query tables to learn about itself
- **Context storage**: The AI can remember conversation context via SQL tables

## Why?

This project explores:
- **Constrained AI**: What happens when you limit an LLM to a formal language?
- **SQL as a communication medium**: Can structured queries create meaningful interaction?
- **Creative problem-solving**: How does an AI adapt when it can't use natural language?

It's a playful experiment in making AI work within unconventional constraints.

## Frontend Specification:

The frontend is a  single-page application designed for interacting with an AI that communicates exclusively through SQL. It provides a split-view interface: a chat interface for sending messages and viewing raw SQL responses, and a "SQL Sandbox" for visualizing the results of the AI's database operations.

### Layout
- **Two-Column Layout**:
    - **Chat Panel (Left)**: Scrollable message history and input area.
    - **SQL Sandbox Panel (Right)**: Real-time visualization of database outputs.


### Chat Interface
- **Message List**: Renders messages with roles (`user`, `assistant`).
    - User messages are displayed as plain text.
    - Assistant messages (SQL) are rendered as a snapshot (so you can reopen preivous sql sandboxes)
- **Input Area**: A form with a text input and submit button
