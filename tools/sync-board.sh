#!/usr/bin/env bash
# Keeps the project board's Status in step with issues and pull requests. Run by .github/workflows/board-status.yml
# (GH_TOKEN must be PROJECT_TOKEN: the built-in token cannot edit a user-owned project).
#
#   tools/sync-board.sh issue N   sync one issue
#   tools/sync-board.sh pr N      sync the issues pull request N closes
#   tools/sync-board.sh sweep     sync every open issue and every issue on the board
#
# Rules: closed -> Done; open with an open pull request that closes it -> In Review; open and assigned ->
# In Progress; otherwise Todo. An open issue never moves backwards, except out of Done (it was reopened).
set -euo pipefail

owner=${PROJECT_OWNER:-jannelaiho}
number=${PROJECT_NUMBER:-1}
repo=${REPO:-jannelaiho/LeviSimulator}
repo_owner=${repo%%/*}
repo_name=${repo##*/}
mode=${1:-}
[ -n "${GH_TOKEN:-}" ] || { echo "::error::The PROJECT_TOKEN secret is not set, so the board was not updated."; exit 1; }

q_project='query($o:String!,$n:Int!){user(login:$o){projectV2(number:$n){id field(name:"Status"){... on ProjectV2SingleSelectField{id options{id name}}}}}}'
project=$(gh api graphql -f o="$owner" -F n="$number" -f query="$q_project")
project_id=$(jq -r '.data.user.projectV2.id' <<<"$project")
field_id=$(jq -r '.data.user.projectV2.field.id' <<<"$project")
[ "$project_id" != null ] || { echo "::error::Cannot read the project; PROJECT_TOKEN needs the project scope (and repo while the repository is private)."; exit 1; }
opt() { jq -r --arg n "$1" '.data.user.projectV2.field.options[]|select(.name==$n)|.id' <<<"$project"; }
for s in Todo "In Progress" "In Review" Done; do
  [ -n "$(opt "$s")" ] || { echo "::error::The project has no $s status."; exit 1; }
done
rank() { case "$1" in "In Progress") echo 1 ;; "In Review") echo 2 ;; Done) echo 4 ;; *) echo 0 ;; esac; }

# Numbers of open issues that an open pull request closes.
reviewing=$(gh api graphql --paginate -f o="$repo_owner" -f r="$repo_name" -f query='
  query($o:String!,$r:String!,$endCursor:String){repository(owner:$o,name:$r){pullRequests(states:OPEN,first:50,after:$endCursor){
    pageInfo{hasNextPage endCursor} nodes{closingIssuesReferences(first:20){nodes{number}}}}}}' \
  --jq '.data.repository.pullRequests.nodes[].closingIssuesReferences.nodes[].number' | sort -u)

# apply NUMBER NODE_ID STATE ASSIGNEES ITEM_ID CURRENT_STATUS
apply() {
  local num=$1 node=$2 state=$3 assignees=$4 item=$5 current=$6 want
  if [ "$state" = CLOSED ]; then want=Done
  elif grep -qx "$num" <<<"$reviewing"; then want="In Review"
  elif [ "$assignees" -gt 0 ]; then want="In Progress"
  else want=Todo; fi

  if [ -z "$item" ]; then
    item=$(gh api graphql -f p="$project_id" -f i="$node" -f query='
      mutation($p:ID!,$i:ID!){addProjectV2ItemById(input:{projectId:$p,contentId:$i}){item{id}}}' \
      --jq '.data.addProjectV2ItemById.item.id')
    current=""
    echo "#$num: added to the board."
  fi
  if [ "$state" = OPEN ] && [ "$current" != Done ] && [ "$(rank "$want")" -le "$(rank "$current")" ] && [ -n "$current" ]; then
    echo "#$num: $current stays."
    return
  fi
  if [ "$current" = "$want" ]; then echo "#$num: already $want."; return; fi
  gh api graphql -f p="$project_id" -f it="$item" -f f="$field_id" -f o="$(opt "$want")" -f query='
    mutation($p:ID!,$it:ID!,$f:ID!,$o:String!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$it,fieldId:$f,value:{singleSelectOptionId:$o}}){projectV2Item{id}}}' >/dev/null
  echo "#$num: ${current:-new} -> $want."
}

sync_issue() {
  local n=$1 i
  i=$(gh api graphql -f o="$repo_owner" -f r="$repo_name" -F n="$n" -f query='
    query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){issue(number:$n){id state assignees{totalCount}
      projectItems(first:20){nodes{id project{id} fieldValueByName(name:"Status"){... on ProjectV2ItemFieldSingleSelectValue{name}}}}}}}')
  jq -e '.data.repository.issue' <<<"$i" >/dev/null || { echo "#$n is not an issue; skipping."; return; }
  local item
  item=$(jq -c --arg p "$project_id" '[.data.repository.issue.projectItems.nodes[]|select(.project.id==$p)]|first // {}' <<<"$i")
  apply "$n" "$(jq -r '.data.repository.issue.id' <<<"$i")" "$(jq -r '.data.repository.issue.state' <<<"$i")" \
    "$(jq -r '.data.repository.issue.assignees.totalCount' <<<"$i")" \
    "$(jq -r '.id // ""' <<<"$item")" "$(jq -r '.fieldValueByName.name // ""' <<<"$item")"
}

case "$mode" in
  issue)
    [[ "${2:-}" =~ ^[0-9]+$ ]] || { echo "usage: $0 issue NUMBER" >&2; exit 2; }
    sync_issue "$2" ;;
  pr)
    [[ "${2:-}" =~ ^[0-9]+$ ]] || { echo "usage: $0 pr NUMBER" >&2; exit 2; }
    gh api graphql -f o="$repo_owner" -f r="$repo_name" -F n="$2" -f query='
      query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){pullRequest(number:$n){closingIssuesReferences(first:20){nodes{number}}}}}' \
      --jq '.data.repository.pullRequest.closingIssuesReferences.nodes[].number' |
    while read -r n; do sync_issue "$n"; done ;;
  sweep)
    # Every issue of the repository (open ones always; closed ones only when they are on the board), so nothing drifts.
    gh api graphql --paginate -f o="$repo_owner" -f r="$repo_name" -f query='
      query($o:String!,$r:String!,$endCursor:String){repository(owner:$o,name:$r){issues(first:100,after:$endCursor,orderBy:{field:UPDATED_AT,direction:DESC}){
        pageInfo{hasNextPage endCursor} nodes{number state projectItems(first:1){totalCount}}}}}' \
      --jq '.data.repository.issues.nodes[]|select(.state=="OPEN" or .projectItems.totalCount>0)|.number' |
    while read -r n; do sync_issue "$n"; done ;;
  *) echo "usage: $0 issue NUMBER | pr NUMBER | sweep" >&2; exit 2 ;;
esac
