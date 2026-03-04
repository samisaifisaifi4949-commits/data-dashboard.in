import express from "express";
import { createServer } from "http";
import { WebSocketServer, WebSocket } from "ws";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const server = createServer(app);
  const wss = new WebSocketServer({ server });

  const PORT = 3000;

  // Store room states in memory
  // In a real app, this would be in a database
  const rooms = new Map<string, { 
    data: any, 
    columns: any, 
    charts: any, 
    summary: string, 
    insights: string[] 
  }>();

  // Store active users per room
  const roomUsers = new Map<string, Set<{ id: string, name: string, color: string }>>();

  wss.on("connection", (ws, req) => {
    let currentRoomId: string | null = null;
    let currentUser: { id: string, name: string, color: string } | null = null;

    ws.on("message", (message) => {
      const data = JSON.parse(message.toString());

      switch (data.type) {
        case "join":
          currentRoomId = data.roomId;
          currentUser = { id: data.userId, name: data.userName, color: data.userColor };
          
          // Add user to room
          if (!roomUsers.has(currentRoomId!)) {
            roomUsers.set(currentRoomId!, new Set());
          }
          roomUsers.get(currentRoomId!)?.add(currentUser!);

          // Send current state to the new user
          const state = rooms.get(currentRoomId!);
          if (state) {
            ws.send(JSON.stringify({ type: "init_state", state }));
          }

          // Broadcast updated user list
          broadcastToRoom(currentRoomId!, { 
            type: "presence", 
            users: Array.from(roomUsers.get(currentRoomId!) || []) 
          });
          break;

        case "update_dashboard":
          if (currentRoomId) {
            rooms.set(currentRoomId, data.state);
            // Broadcast to others in the room
            broadcastToRoom(currentRoomId, { 
              type: "dashboard_updated", 
              state: data.state,
              senderId: currentUser?.id
            }, ws);
          }
          break;
      }
    });

    ws.on("close", () => {
      if (currentRoomId && currentUser) {
        const users = roomUsers.get(currentRoomId);
        if (users) {
          // Remove user by ID comparison
          for (const u of users) {
            if (u.id === currentUser.id) {
              users.delete(u);
              break;
            }
          }
          broadcastToRoom(currentRoomId, { 
            type: "presence", 
            users: Array.from(users) 
          });
        }
      }
    });
  });

  function broadcastToRoom(roomId: string, data: any, skipWs?: WebSocket) {
    const payload = JSON.stringify(data);
    wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN && client !== skipWs) {
        // In a real implementation with rooms, we'd check if client is in roomId
        // For this demo, we'll include the roomId in the broadcast and clients will filter
        // or we could store the roomId on the ws object.
        // Let's attach roomId to the ws object for simplicity.
        if ((client as any).roomId === roomId) {
          client.send(payload);
        }
      }
    });
  }

  // Helper to attach roomId to ws
  wss.on('connection', (ws: any, req) => {
    ws.on('message', (msg: any) => {
      const data = JSON.parse(msg.toString());
      if (data.type === 'join') {
        ws.roomId = data.roomId;
      }
    });
  });

  // API routes
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
