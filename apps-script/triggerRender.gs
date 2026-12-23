/**
 * Commits Gemini-generated video HTML and starts the GitHub Actions renderer.
 * Store GITHUB_TOKEN, GITHUB_REPO and (optionally) GITHUB_BRANCH in Script Properties.
 * The token is never written into the HTML or this repository.
 */
function triggerVideoRender(html, outputName) {
  if (!html || typeof html !== "string") throw new Error("Video HTML is required.");
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty("GITHUB_TOKEN");
  var repo = props.getProperty("GITHUB_REPO") || "EngMujakata/Electrify-AI-Manager-";
  var branch = props.getProperty("GITHUB_BRANCH") || "main";
  if (!token) throw new Error("Missing GITHUB_TOKEN in Apps Script Script Properties.");

  var path = "templates/job.html";
  var api = "https://api.github.com/repos/" + repo + "/contents/" + path;
  var headers = {
    Authorization: "Bearer " + token,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28"
  };

  var current = UrlFetchApp.fetch(api + "?ref=" + encodeURIComponent(branch), {
    method: "get", headers: headers, muteHttpExceptions: true
  });
  var sha = null;
  if (current.getResponseCode() === 200) {
    sha = JSON.parse(current.getContentText()).sha;
  } else if (current.getResponseCode() !== 404) {
    throw new Error("Could not read current template: " + current.getContentText());
  }

  var payload = {
    message: "Update generated video template",
    content: Utilities.base64Encode(Utilities.newBlob(html, "text/html").getBytes()),
    branch: branch
  };
  if (sha) payload.sha = sha;
  var saved = UrlFetchApp.fetch(api, {
    method: "put", contentType: "application/json",
    headers: headers, payload: JSON.stringify(payload), muteHttpExceptions: true
  });
  if (saved.getResponseCode() < 200 || saved.getResponseCode() >= 300) {
    throw new Error("Template commit failed: " + saved.getContentText());
  }

  var dispatchUrl = "https://api.github.com/repos/" + repo + "/actions/workflows/render.yml/dispatches";
  var dispatch = UrlFetchApp.fetch(dispatchUrl, {
    method: "post", contentType: "application/json", headers: headers,
    payload: JSON.stringify({
      ref: branch,
      inputs: {
        template_path: path,
        output_name: outputName || "output.mp4",
        publish_to_facebook: "false"
      }
    }),
    muteHttpExceptions: true
  });
  if (dispatch.getResponseCode() !== 204) {
    throw new Error("Workflow dispatch failed (" + dispatch.getResponseCode() + "): " + dispatch.getContentText());
  }
  return { success: true, message: "Video render started. Check the Actions tab for the MP4 artifact." };
}
