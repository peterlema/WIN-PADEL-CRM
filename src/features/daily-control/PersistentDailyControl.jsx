import DailyControl from './DailyControl.jsx'
import {callDailyControl} from './reviewApi.js'
import {createDailyControlRepository} from './reviewRepository.js'
const repository=createDailyControlRepository(callDailyControl)
// Integration remains exclusively in the Administration team's scope.
export default function PersistentDailyControl({user,...props}) {
 return <DailyControl {...props} user={user} reviewRepository={repository}/>
}
