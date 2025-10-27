const socket = io();
const videoGrid = document.getElementById('video-grid');
const controls = document.getElementById('controls');
const username = localStorage.getItem('username') || 'Anonymous';
document.getElementById('user').textContent = username;

let myStream;
let myVideo = document.createElement('video');
myVideo.muted = true;
let roomId;

const peers = {};
const remoteVideos = {};

const rtcConfig = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
};

async function createRoom() {
  roomId = Math.random().toString(36).substring(2, 8);
  alert(`Room Created: ${roomId}`);
  joinRoom();
}

function joinRoom() {
  roomId = roomId || document.getElementById('roomInput').value.trim();
  if (!roomId) return alert("Enter room ID!");
  initVideoCall(roomId);
}

async function initVideoCall(rId) {
  roomId = rId;
  controls.style.display = "block";

  try {
    myStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
  } catch (err) {
    alert('Cannot access camera or microphone: ' + err.message);
    return;
  }

  addVideoStream(myVideo, myStream, 'local');

  socket.emit('join-room', roomId, username);

  socket.on('all-users', async (users) => {
    for (const userId of users) await createOffer(userId);
  });

  socket.on('user-joined', async ({ socketId, username }) => {
    console.log(username, 'joined');
    await createOffer(socketId);
  });

  socket.on('offer', async ({ sdp, caller }) => {
    await handleOffer(caller, sdp);
  });

  socket.on('answer', async ({ sdp, answerer }) => {
    const pc = peers[answerer];
    if (pc) await pc.setRemoteDescription(new RTCSessionDescription(sdp));
  });

  socket.on('ice-candidate', async ({ candidate, from }) => {
    const pc = peers[from];
    if (pc && candidate) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (e) {
        console.error("ICE add error", e);
      }
    }
  });

  socket.on('user-left', (id) => {
    removePeer(id);
  });

  // --- NEW: Listen for raised hands ---
  socket.on('hand-raised', (fromUser) => {
    alert(`${fromUser} raised their hand ✋`);
  });
}

function createPeerConnection(targetId) {
  const pc = new RTCPeerConnection(rtcConfig);

  // When new ICE candidate found, send it
  pc.onicecandidate = (event) => {
    if (event.candidate) {
      socket.emit('ice-candidate', { target: targetId, candidate: event.candidate });
    }
  };

  // Handle new remote track
  pc.ontrack = (event) => {
    console.log("Got remote track from", targetId);
    let remoteVideo = remoteVideos[targetId];
    if (!remoteVideo) {
      remoteVideo = document.createElement('video');
      remoteVideo.autoplay = true;
      remoteVideo.playsInline = true;
      addVideoStream(remoteVideo, event.streams[0], targetId);
      remoteVideos[targetId] = remoteVideo;
    } else {
      remoteVideo.srcObject = event.streams[0];
    }
  };

  // addStream fallback (for Safari or older browsers)
  pc.onaddstream = (event) => {
    console.log("Fallback: onaddstream triggered");
    let remoteVideo = remoteVideos[targetId];
    if (!remoteVideo) {
      remoteVideo = document.createElement('video');
      remoteVideo.autoplay = true;
      remoteVideo.playsInline = true;
      addVideoStream(remoteVideo, event.stream, targetId);
      remoteVideos[targetId] = remoteVideo;
    }
  };

  // Add local stream
  if (myStream) {
    myStream.getTracks().forEach(track => pc.addTrack(track, myStream));
  }

  peers[targetId] = pc;
  return pc;
}

async function createOffer(targetId) {
  const pc = createPeerConnection(targetId);
  try {
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit('offer', { target: targetId, sdp: pc.localDescription, caller: socket.id });
  } catch (err) {
    console.error('Offer error:', err);
  }
}

async function handleOffer(callerId, sdp) {
  const pc = createPeerConnection(callerId);
  try {
    await pc.setRemoteDescription(new RTCSessionDescription(sdp));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    socket.emit('answer', { target: callerId, sdp: pc.localDescription, answerer: socket.id });
  } catch (err) {
    console.error('Answer error:', err);
  }
}

function addVideoStream(video, stream, id) {
  video.srcObject = stream;
  video.addEventListener('loadedmetadata', () => video.play());
  if (id) video.dataset.id = id;
  videoGrid.appendChild(video);
}

function toggleMic() {
  if (!myStream) return;
  const track = myStream.getAudioTracks()[0];
  if (track) track.enabled = !track.enabled;
}

function toggleVideo() {
  if (!myStream) return;
  const track = myStream.getVideoTracks()[0];
  if (track) track.enabled = !track.enabled;
}

function raiseHand() {
  socket.emit('hand-raised', username);
}

function hangUp() {
  if (myStream) myStream.getTracks().forEach(t => t.stop());
  Object.values(peers).forEach(pc => pc.close());
  socket.disconnect();
  alert("Call ended");
  window.location = "index.html";
}

function removePeer(id) {
  const vid = remoteVideos[id];
  if (vid && vid.parentElement) vid.parentElement.removeChild(vid);
  delete remoteVideos[id];
  if (peers[id]) peers[id].close();
  delete peers[id];
}
