import { contextBridge } from "electron";

contextBridge.exposeInMainWorld("aiEditor", {
  version: "0.1.0",
});
