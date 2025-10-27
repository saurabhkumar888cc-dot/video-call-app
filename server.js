const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const rooms = {};

io.on('connection', (socket) => {
  console.log('New connection:', socket.id);

  socket.on('join-room', (roomId, username) => {
    socket.join(roomId);
    socket.username = username;

    if (!rooms[roomId]) rooms[roomId] = [];
    rooms[roomId].push(socket.id);

    // Send list of existing users to the new one
    socket.emit('all-users', rooms[roomId].filter(id => id !== socket.id));

    // Notify others that a user joined
    socket.to(roomId).emit('user-joined', { socketId: socket.id, username });
  });

  socket.on('offer', (data) => {
    io.to(data.target).emit('offer', { sdp: data.sdp, caller: data.caller });
  });

  socket.on('answer', (data) => {
    io.to(data.target).emit('answer', { sdp: data.sdp, answerer: data.answerer });
  });

  socket.on('ice-candidate', (data) => {
    io.to(data.target).emit('ice-candidate', { candidate: data.candidate, from: socket.id });
  });

  // ✅ NEW: Handle “raise hand” event and broadcast to everyone in the room
  socket.on('hand-raised', (username) => {
    const roomsJoined = Array.from(socket.rooms).filter(r => r !== socket.id);
    roomsJoined.forEach(roomId => {
      socket.to(roomId).emit('hand-raised', username);
    });
  });

  socket.on('disconnect', () => {
    for (const roomId in rooms) {
      rooms[roomId] = rooms[roomId].filter(id => id !== socket.id);
      socket.to(roomId).emit('user-left', socket.id);
      if (rooms[roomId].length === 0) delete rooms[roomId];
    }
    console.log('Disconnected:', socket.id);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
