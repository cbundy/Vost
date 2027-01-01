/** Shown instead of the app on the WebGL engine page when the browser gives no WebGL: a retry cannot help. */
export default function EngineUnavailable() {
  return (
    <div className="startup-error" role="alert">
      <h1>This page needs WebGL</h1>
      <p>/webgl draws the chart with Vost's own WebGL engine, and this browser gives it no WebGL. The main page works without it.</p>
      <a href="/">Open the main page</a>
    </div>
  );
}
