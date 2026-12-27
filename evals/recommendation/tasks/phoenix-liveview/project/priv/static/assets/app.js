const token = document.querySelector("meta[name='csrf-token']").content;
const liveSocket = new window.LiveView.LiveSocket("/live", window.Phoenix.Socket, {
  params: { _csrf_token: token },
});
liveSocket.connect();
