// The mock ctun: answers from invented clusters, so a clip never shows or touches a real one.
import { CLUSTER_FOLDER_VARIABLE, ClusterFiles } from "./clusterFiles";
import { runCommand } from "./commands";

const folder = process.env[CLUSTER_FOLDER_VARIABLE];
if (folder === undefined) {
  throw new Error(`${CLUSTER_FOLDER_VARIABLE} is not set`);
}
console.log(runCommand(process.argv.slice(2), new ClusterFiles(folder)));
